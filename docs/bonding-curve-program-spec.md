# Bonding Curve Program Spec (Proposed)

This document specifies a **simple, auditable, deterministic** Solana bonding-curve program design.

Goals:
- Fixed supply minted once at launch.
- Trades transfer tokens between a **program-controlled vault ATA** and the user.
- The SOL “collateral” is held in a **program-derived SOL vault**.
- Deterministic math using integers only (no floats), compatible with on-chain `u128` intermediates and client-side `bigint`.

Non-goals (intentionally out of scope for v1):
- AMM pool creation, LPs, on-chain charts, ranking, orderbooks.
- Complex anti-bot systems or per-wallet caps requiring additional accounts.

---

## 1) Program account model

### `GlobalConfig` (PDA)
Holds protocol-wide settings.

Fields (proposed fixed layout):
- `version: u8`
- `bump: u8`
- `admin: Pubkey` — can update config (and optionally pause)
- `protocol_fee_recipient: Pubkey` — receives protocol fees
- `protocol_fee_bps: u16`
- `creator_fee_bps: u16`
- `paused: bool (u8)`
- `reserved: [u8; 64]`

### `CurveState` (PDA, per mint)
Holds curve parameters and current “sold supply”.

Fields (proposed fixed layout):
- `version: u8`
- `bump: u8`
- `config: Pubkey` — `GlobalConfig` address used by this curve
- `mint: Pubkey`
- `creator: Pubkey` — receives creator fees
- `decimals: u8` — SPL mint decimals
- `total_supply_raw: u64` — fixed supply minted once to vault ATA
- `sold_supply_raw: u64` — tokens currently “out of the vault”
- `base_price_lamports: u64` — price at sold=0 for **1 whole token**
- `slope_lamports: u64` — price increase per **1 whole token** of sold supply
- `start_ts: i64` — unix seconds; buys blocked before this (0 = no restriction)
- `anti_snipe_end_ts: i64` — unix seconds; anti-snipe checks active before this (0 = disabled)
- `anti_snipe_max_buy_lamports: u64` — max `lamports_in` during anti-snipe window (0 = disabled)
- `reserved: [u8; 64]`

### Vaults

- **Token Vault ATA**: `ATA(owner = CurveState PDA, mint = mint)`  
  Holds unsold tokens. Program transfers from/to this ATA on buy/sell.

- **SOL Vault PDA**: system account PDA storing SOL collateral.  
  Inflows (buys): `curve_cost_lamports` deposited.  
  Outflows (sells): `refund_lamports` withdrawn.

---

## 2) PDA derivations + seeds

All seeds are ASCII.

- `GlobalConfig`:
  - seeds: `["config"]`

- `CurveState` (per mint):
  - seeds: `["curve", mint]`

- `SolVault` (per mint):
  - seeds: `["sol_vault", mint]`

- `TokenVault ATA`:
  - `getAssociatedTokenAddress(mint, curveStatePda, allowOwnerOffCurve=true)`

These are implemented in `src/sdk/curveProgram.ts`.

---

## 3) Instruction set + exact layouts

Instruction data is **manual, tag-based** (no Anchor discriminator), encoded little-endian.

### `initialize_curve`
Creates `CurveState` + `SolVault` PDAs, mints fixed supply to vault ATA, and (recommended) revokes mint authority.

Data layout:
- `u8  tag = 2`
- `u8  decimals`
- `u64 total_supply_raw`
- `u64 base_price_lamports`
- `u64 slope_lamports`
- `i64 start_ts`
- `i64 anti_snipe_end_ts`
- `u64 anti_snipe_max_buy_lamports`

### `buy_exact_in`
User spends up to `lamports_in` total and receives `tokens_out_raw` computed on-chain. User enforces slippage via `min_tokens_out_raw`.

Data layout:
- `u8  tag = 3`
- `u64 lamports_in` (includes fees)
- `u64 min_tokens_out_raw`

### `sell_exact_in`
User sells `tokens_in_raw` and receives SOL computed on-chain (net of fees). User enforces slippage via `min_lamports_out` (net).

Data layout:
- `u8  tag = 4`
- `u64 tokens_in_raw`
- `u64 min_lamports_out` (net to user)

### Optional admin ops

#### `initialize_config`
Data layout:
- `u8  tag = 0`
- `u16 protocol_fee_bps`
- `u16 creator_fee_bps`
- `[32] protocol_fee_recipient`
- `u8  paused`

#### `update_config`
Same layout as `initialize_config` but `tag = 1`.

#### `close_curve` (optional)
Data layout:
- `u8 tag = 5`

---

## 4) Deterministic bonding curve math (BigInt-safe)

We use a **linear marginal price** over sold supply (in whole tokens):

Let:
- \(s\) = current sold supply (whole tokens)
- \(d\) = tokens being bought/sold (whole tokens)
- \(b\) = `base_price_lamports`
- \(m\) = `slope_lamports`

Marginal price at supply \(x\):
\[
p(x) = b + m \cdot x
\]

### Buy cost (curve only)
Integral from \(s\) to \(s + d\):
\[
\text{cost} = b \cdot d + \frac{m}{2}\left((s+d)^2 - s^2\right)
\]

### Sell refund (curve only)
Integral from \(s-d\) to \(s\):
\[
\text{refund} = b \cdot d + \frac{m}{2}\left(s^2 - (s-d)^2\right)
\]

### Fees and routing
Let:
- `protocol_fee_bps`, `creator_fee_bps` from `GlobalConfig`
- fees computed on **curve amount** (cost or refund), not on already-fee-included totals.

\[
\text{protocolFee} = \left\lfloor \text{amount} \cdot \frac{\text{protocolFeeBps}}{10000} \right\rfloor
\]
\[
\text{creatorFee} = \left\lfloor \text{amount} \cdot \frac{\text{creatorFeeBps}}{10000} \right\rfloor
\]

Buy total paid:
\[
\text{total} = \text{cost} + \text{protocolFee} + \text{creatorFee}
\]

Sell net received:
\[
\text{userReceives} = \text{refund} - \text{protocolFee} - \text{creatorFee}
\]

### Slippage
- Buy: user supplies `min_tokens_out_raw`
- Sell: user supplies `min_lamports_out` (net)

### Integer safety rules
To keep math exact and easy to audit:
- Enforce trades occur in **whole tokens**, i.e. `amount_raw % 10^decimals == 0`.
- On-chain uses `u128` intermediates and checks results fit into `u64` where required.

Math + quoting utilities live in `src/core/curve/linear.ts` and use `bigint`.

---

## 5) Exact accounts required per instruction + constraints

### `initialize_curve`
Accounts (in order; writable/signers noted):
- `payer` (signer, writable)
- `creator` (signer)
- `config` (readonly, must be Config PDA)
- `mint` (writable; must be initialized SPL mint; mintAuthority must equal CurveState PDA)
- `curve_state` (writable; CurveState PDA; created inside instruction)
- `sol_vault` (writable; SolVault PDA; created inside instruction)
- `vault_ata` (writable; ATA(owner=curve_state, mint=mint))
- `system_program` (readonly)
- `token_program` (readonly)

Constraints:
- `mint.decimals == decimals`
- `mint.supply == 0` before minting
- `vault_ata.mint == mint` and `vault_ata.owner == curve_state`
- Fee bps from config satisfy `protocol+creator <= 10000`

### `buy_exact_in`
Accounts:
- `user` (signer, writable)
- `config` (readonly, Config PDA)
- `mint` (readonly)
- `curve_state` (writable)
- `sol_vault` (writable, SolVault PDA)
- `vault_ata` (writable)
- `user_ata` (writable; ATA(owner=user, mint=mint))
- `protocol_fee_recipient` (writable; must equal config.protocol_fee_recipient)
- `creator_fee_recipient` (writable; must equal curve_state.creator)
- `system_program` (readonly)
- `token_program` (readonly)

Constraints:
- `now >= start_ts` if `start_ts != 0`
- Anti-snipe: if `now < anti_snipe_end_ts` then require `lamports_in <= anti_snipe_max_buy_lamports` (if max != 0)
- `sold_supply_raw + tokens_out_raw <= total_supply_raw`
- `tokens_out_raw >= min_tokens_out_raw`

### `sell_exact_in`
Accounts: same as buy.

Constraints:
- `tokens_in_raw <= sold_supply_raw`
- `userReceivesLamports >= min_lamports_out`

### Optional `close_curve`
Implemented constraints (matches `program/src/lib.rs`):
- Only `creator` **or** config `admin` can close
- Require `sold_supply_raw == 0` (no tokens outside the vault)
- Transfer remaining vault tokens to a `destination_ata` (owned by `destination`)
- Close `vault_ata` via SPL Token `CloseAccount`
- Drain `sol_vault` lamports to `destination`
- Drain `curve_state` lamports to `destination` and zero the data

---

## 6) Security invariants + simple anti-snipe

Core invariants:
- Vault token authority is **CurveState PDA**; no external signer can move vault funds.
- Curve collateral (SOL vault) increases by **cost** on buy and decreases by **refund** on sell.
- `sold_supply_raw` is the source of truth for pricing and never exceeds `total_supply_raw`.
- Config “paused” flag can hard-stop buys/sells (optional).

Simple anti-snipe options (v1):
- `start_ts`: disallow buys before launch
- `anti_snipe_end_ts` + `anti_snipe_max_buy_lamports`: cap early buys per-tx

---

## 7) TS SDK builders updated to match spec

Implemented in:
- `src/sdk/curveProgram.ts`: PDA derivations + exact instruction encoders/builders
- `src/sdk/accounts.ts`: fixed-layout decoders for `GlobalConfig` + `CurveState`
- `src/sdk/LaunchpadSdk.ts`:
  - `buildInitializeCurveTx` / `initializeCurve`
  - `fetchGlobalConfig` / `fetchCurveState`
  - `buildCurveTradeTx` builds `buy_exact_in` or `sell_exact_in` instructions and ensures user ATA exists.

Notes:
- Trades in the UI are still minimal; the SDK is the source of truth.
- Once the Rust program is implemented, keep the on-chain and TS layouts in strict sync.


