import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";

/**
 * Bonding curve program spec (proposed):
 * - Config PDA:      ["config"]
 * - CurveState PDA:  ["curve", mint]
 * - SOL Vault PDA:   ["sol_vault", mint] (system-owned; holds curve collateral)
 * - Token Vault ATA: ATA(owner=CurveState PDA, mint=mint)
 */

export const CURVE_SEED = "curve";
export const CONFIG_SEED = "config";
export const SOL_VAULT_SEED = "sol_vault";

export const CurveIx = {
  InitializeConfig: 0,
  UpdateConfig: 1,
  InitializeCurve: 2,
  BuyExactIn: 3,
  SellExactIn: 4,
  CloseCurve: 5,
} as const;

export type CurveIxTag = (typeof CurveIx)[keyof typeof CurveIx];

export function deriveConfigPda(programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from(CONFIG_SEED, "utf8")], programId)[0];
}

export function deriveCurveStatePda(programId: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(CURVE_SEED, "utf8"), mint.toBuffer()],
    programId,
  )[0];
}

export function deriveSolVaultPda(programId: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(SOL_VAULT_SEED, "utf8"), mint.toBuffer()],
    programId,
  )[0];
}

export function deriveVaultAta(mint: PublicKey, curveState: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(mint, curveState, true);
}

function u16LE(value: number): Buffer {
  if (!Number.isInteger(value) || value < 0 || value > 65_535) throw new Error("u16 out of range");
  const b = Buffer.alloc(2);
  b.writeUInt16LE(value);
  return b;
}

function u64LE(value: bigint): Buffer {
  if (value < 0n || value > 18446744073709551615n) throw new Error("u64 out of range");
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(value);
  return b;
}

function i64LE(value: bigint): Buffer {
  const min = -(2n ** 63n);
  const max = 2n ** 63n - 1n;
  if (value < min || value > max) throw new Error("i64 out of range");
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(value);
  return b;
}

export type InitializeConfigArgs = {
  protocolFeeBps: number; // u16
  creatorFeeBps: number; // u16
  protocolFeeRecipient: PublicKey; // 32 bytes
  paused?: boolean; // u8
};

export function encodeInitializeConfig(args: InitializeConfigArgs): Buffer {
  const paused = args.paused ? 1 : 0;
  return Buffer.concat([
    Buffer.from([CurveIx.InitializeConfig]),
    u16LE(args.protocolFeeBps),
    u16LE(args.creatorFeeBps),
    args.protocolFeeRecipient.toBuffer(),
    Buffer.from([paused]),
  ]);
}

export type UpdateConfigArgs = {
  protocolFeeBps: number; // u16
  creatorFeeBps: number; // u16
  protocolFeeRecipient: PublicKey; // 32 bytes
  paused?: boolean; // u8
};

export function encodeUpdateConfig(args: UpdateConfigArgs): Buffer {
  const paused = args.paused ? 1 : 0;
  return Buffer.concat([
    Buffer.from([CurveIx.UpdateConfig]),
    u16LE(args.protocolFeeBps),
    u16LE(args.creatorFeeBps),
    args.protocolFeeRecipient.toBuffer(),
    Buffer.from([paused]),
  ]);
}

export type InitializeCurveArgs = {
  decimals: number; // u8
  totalSupplyRaw: bigint; // u64
  basePriceLamports: bigint; // u64 (per whole token)
  slopeLamports: bigint; // u64 (per whole token)
  startTs?: bigint; // i64 unix seconds
  antiSnipeEndTs?: bigint; // i64 unix seconds
  antiSnipeMaxBuyLamports?: bigint; // u64
};

/**
 * initialize_curve instruction layout:
 * - u8  tag = 2
 * - u8  decimals
 * - u64 total_supply_raw
 * - u64 base_price_lamports
 * - u64 slope_lamports
 * - i64 start_ts
 * - i64 anti_snipe_end_ts
 * - u64 anti_snipe_max_buy_lamports
 */
export function encodeInitializeCurve(args: InitializeCurveArgs): Buffer {
  const startTs = args.startTs ?? 0n;
  const antiSnipeEndTs = args.antiSnipeEndTs ?? 0n;
  const antiSnipeMaxBuyLamports = args.antiSnipeMaxBuyLamports ?? 0n;

  if (!Number.isInteger(args.decimals) || args.decimals < 0 || args.decimals > 18)
    throw new Error("decimals must be 0..18");

  return Buffer.concat([
    Buffer.from([CurveIx.InitializeCurve]),
    Buffer.from([args.decimals]),
    u64LE(args.totalSupplyRaw),
    u64LE(args.basePriceLamports),
    u64LE(args.slopeLamports),
    i64LE(startTs),
    i64LE(antiSnipeEndTs),
    u64LE(antiSnipeMaxBuyLamports),
  ]);
}

export type BuyExactInArgs = {
  lamportsIn: bigint; // u64 total spend (includes fees)
  minTokensOutRaw: bigint; // u64
};

/**
 * buy_exact_in instruction layout:
 * - u8  tag = 3
 * - u64 lamports_in
 * - u64 min_tokens_out_raw
 */
export function encodeBuyExactIn(args: BuyExactInArgs): Buffer {
  return Buffer.concat([
    Buffer.from([CurveIx.BuyExactIn]),
    u64LE(args.lamportsIn),
    u64LE(args.minTokensOutRaw),
  ]);
}

export type SellExactInArgs = {
  tokensInRaw: bigint; // u64
  minLamportsOut: bigint; // u64 (net to user)
};

/**
 * sell_exact_in instruction layout:
 * - u8  tag = 4
 * - u64 tokens_in_raw
 * - u64 min_lamports_out
 */
export function encodeSellExactIn(args: SellExactInArgs): Buffer {
  return Buffer.concat([
    Buffer.from([CurveIx.SellExactIn]),
    u64LE(args.tokensInRaw),
    u64LE(args.minLamportsOut),
  ]);
}

export function buildInitializeConfigInstruction(args: {
  programId: PublicKey;
  admin: PublicKey;
  config?: PublicKey;
  data: InitializeConfigArgs;
}): TransactionInstruction {
  const config = args.config ?? deriveConfigPda(args.programId);
  return new TransactionInstruction({
    programId: args.programId,
    keys: [
      { pubkey: args.admin, isSigner: true, isWritable: true },
      { pubkey: config, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: encodeInitializeConfig(args.data),
  });
}

export function buildUpdateConfigInstruction(args: {
  programId: PublicKey;
  admin: PublicKey;
  config?: PublicKey;
  data: UpdateConfigArgs;
}): TransactionInstruction {
  const config = args.config ?? deriveConfigPda(args.programId);
  return new TransactionInstruction({
    programId: args.programId,
    keys: [
      { pubkey: args.admin, isSigner: true, isWritable: true },
      { pubkey: config, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: encodeUpdateConfig(args.data),
  });
}

export function buildInitializeCurveInstruction(args: {
  programId: PublicKey;
  payer: PublicKey;
  creator: PublicKey;
  mint: PublicKey;
  config?: PublicKey;
  curveState?: PublicKey;
  solVault?: PublicKey;
  vaultAta?: PublicKey;
  data: InitializeCurveArgs;
}): TransactionInstruction {
  const config = args.config ?? deriveConfigPda(args.programId);
  const curveState = args.curveState ?? deriveCurveStatePda(args.programId, args.mint);
  const solVault = args.solVault ?? deriveSolVaultPda(args.programId, args.mint);
  const vaultAta = args.vaultAta ?? deriveVaultAta(args.mint, curveState);

  return new TransactionInstruction({
    programId: args.programId,
    keys: [
      { pubkey: args.payer, isSigner: true, isWritable: true },
      { pubkey: args.creator, isSigner: true, isWritable: false },
      { pubkey: config, isSigner: false, isWritable: false },
      { pubkey: args.mint, isSigner: false, isWritable: true },
      { pubkey: curveState, isSigner: false, isWritable: true },
      { pubkey: solVault, isSigner: false, isWritable: true },
      { pubkey: vaultAta, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: encodeInitializeCurve(args.data),
  });
}

export function buildBuyExactInInstruction(args: {
  programId: PublicKey;
  user: PublicKey;
  mint: PublicKey;
  config?: PublicKey;
  curveState?: PublicKey;
  solVault?: PublicKey;
  vaultAta?: PublicKey;
  userAta?: PublicKey;
  protocolFeeRecipient: PublicKey;
  creatorFeeRecipient: PublicKey;
  data: BuyExactInArgs;
}): TransactionInstruction {
  const config = args.config ?? deriveConfigPda(args.programId);
  const curveState = args.curveState ?? deriveCurveStatePda(args.programId, args.mint);
  const solVault = args.solVault ?? deriveSolVaultPda(args.programId, args.mint);
  const vaultAta = args.vaultAta ?? deriveVaultAta(args.mint, curveState);
  const userAta = args.userAta ?? getAssociatedTokenAddressSync(args.mint, args.user);

  return new TransactionInstruction({
    programId: args.programId,
    keys: [
      { pubkey: args.user, isSigner: true, isWritable: true },
      { pubkey: config, isSigner: false, isWritable: false },
      { pubkey: args.mint, isSigner: false, isWritable: false },
      { pubkey: curveState, isSigner: false, isWritable: true },
      { pubkey: solVault, isSigner: false, isWritable: true },
      { pubkey: vaultAta, isSigner: false, isWritable: true },
      { pubkey: userAta, isSigner: false, isWritable: true },
      { pubkey: args.protocolFeeRecipient, isSigner: false, isWritable: true },
      { pubkey: args.creatorFeeRecipient, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: encodeBuyExactIn(args.data),
  });
}

export function buildSellExactInInstruction(args: {
  programId: PublicKey;
  user: PublicKey;
  mint: PublicKey;
  config?: PublicKey;
  curveState?: PublicKey;
  solVault?: PublicKey;
  vaultAta?: PublicKey;
  userAta?: PublicKey;
  protocolFeeRecipient: PublicKey;
  creatorFeeRecipient: PublicKey;
  data: SellExactInArgs;
}): TransactionInstruction {
  const config = args.config ?? deriveConfigPda(args.programId);
  const curveState = args.curveState ?? deriveCurveStatePda(args.programId, args.mint);
  const solVault = args.solVault ?? deriveSolVaultPda(args.programId, args.mint);
  const vaultAta = args.vaultAta ?? deriveVaultAta(args.mint, curveState);
  const userAta = args.userAta ?? getAssociatedTokenAddressSync(args.mint, args.user);

  return new TransactionInstruction({
    programId: args.programId,
    keys: [
      { pubkey: args.user, isSigner: true, isWritable: true },
      { pubkey: config, isSigner: false, isWritable: false },
      { pubkey: args.mint, isSigner: false, isWritable: false },
      { pubkey: curveState, isSigner: false, isWritable: true },
      { pubkey: solVault, isSigner: false, isWritable: true },
      { pubkey: vaultAta, isSigner: false, isWritable: true },
      { pubkey: userAta, isSigner: false, isWritable: true },
      { pubkey: args.protocolFeeRecipient, isSigner: false, isWritable: true },
      { pubkey: args.creatorFeeRecipient, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: encodeSellExactIn(args.data),
  });
}

/**
 * close_curve instruction layout:
 * - u8 tag = 5
 */
export function encodeCloseCurve(): Buffer {
  return Buffer.from([CurveIx.CloseCurve]);
}

export function buildCloseCurveInstruction(args: {
  programId: PublicKey;
  authority: PublicKey;
  destination: PublicKey;
  mint: PublicKey;
  config?: PublicKey;
  curveState?: PublicKey;
  solVault?: PublicKey;
  vaultAta?: PublicKey;
  destinationAta?: PublicKey;
}): TransactionInstruction {
  const config = args.config ?? deriveConfigPda(args.programId);
  const curveState = args.curveState ?? deriveCurveStatePda(args.programId, args.mint);
  const solVault = args.solVault ?? deriveSolVaultPda(args.programId, args.mint);
  const vaultAta = args.vaultAta ?? deriveVaultAta(args.mint, curveState);
  const destinationAta =
    args.destinationAta ??
    getAssociatedTokenAddressSync(args.mint, args.destination);

  return new TransactionInstruction({
    programId: args.programId,
    keys: [
      { pubkey: args.authority, isSigner: true, isWritable: true },
      { pubkey: config, isSigner: false, isWritable: false },
      { pubkey: args.mint, isSigner: false, isWritable: false },
      { pubkey: curveState, isSigner: false, isWritable: true },
      { pubkey: solVault, isSigner: false, isWritable: true },
      { pubkey: vaultAta, isSigner: false, isWritable: true },
      { pubkey: args.destination, isSigner: false, isWritable: true },
      { pubkey: destinationAta, isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: encodeCloseCurve(),
  });
}


