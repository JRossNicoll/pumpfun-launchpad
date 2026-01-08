//! Bonding curve program (non-Anchor, tag-based, little-endian).
//!
//! This implementation is designed for **clarity + auditability**:
//! - Explicit PDA checks
//! - Explicit account owner checks
//! - Deterministic integer-only math (no floats)
//! - Fixed layouts matching `docs/bonding-curve-program-spec.md`
//!
//! NOTE: This is a skeleton intended to be audited and iterated on.

use solana_program::{
    account_info::{next_account_info, AccountInfo},
    clock::Clock,
    entrypoint,
    entrypoint::ProgramResult,
    msg,
    program::{invoke, invoke_signed},
    program_error::ProgramError,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction,
    sysvar::Sysvar,
};

use spl_associated_token_account::get_associated_token_address;
use spl_token::state::{Account as SplAccount, Mint as SplMint};

mod error;
mod instruction;
mod logic;
mod math;
mod state;
#[cfg(test)]
mod tests;

use error::CurveError;
use instruction::*;
use logic::*;
use state::*;

// Seeds (must match TS SDK + docs).
pub const CONFIG_SEED: &[u8] = b"config";
pub const CURVE_SEED: &[u8] = b"curve";
pub const SOL_VAULT_SEED: &[u8] = b"sol_vault";

entrypoint!(process_instruction);

pub fn process_instruction(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    let (tag, _rest) = data.split_first().ok_or(CurveError::InvalidInstruction)?;

    match *tag {
        TAG_INITIALIZE_CONFIG => {
            let ix = parse_initialize_config(data)?;
            process_initialize_config(program_id, accounts, ix)
        }
        TAG_UPDATE_CONFIG => {
            let ix = parse_update_config(data)?;
            process_update_config(program_id, accounts, ix)
        }
        TAG_INITIALIZE_CURVE => {
            let ix = parse_initialize_curve(data)?;
            process_initialize_curve(program_id, accounts, ix)
        }
        TAG_BUY_EXACT_IN => {
            let ix = parse_buy_exact_in(data)?;
            process_buy_exact_in(program_id, accounts, ix)
        }
        TAG_SELL_EXACT_IN => {
            let ix = parse_sell_exact_in(data)?;
            process_sell_exact_in(program_id, accounts, ix)
        }
        TAG_CLOSE_CURVE => {
            let ix = parse_close_curve(data)?;
            process_close_curve(program_id, accounts, ix)
        }
        _ => Err(CurveError::InvalidInstruction.into()),
    }
}

fn assert_system_program(ai: &AccountInfo) -> Result<(), CurveError> {
    if *ai.key != solana_program::system_program::id() {
        return Err(CurveError::InvalidSystemProgram);
    }
    Ok(())
}

fn assert_token_program(ai: &AccountInfo) -> Result<(), CurveError> {
    if *ai.key != spl_token::id() {
        return Err(CurveError::InvalidTokenProgram);
    }
    Ok(())
}

fn derive_config_pda(program_id: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[CONFIG_SEED], program_id)
}

fn derive_curve_pda(program_id: &Pubkey, mint: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[CURVE_SEED, mint.as_ref()], program_id)
}

fn derive_sol_vault_pda(program_id: &Pubkey, mint: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[SOL_VAULT_SEED, mint.as_ref()], program_id)
}

// NOTE: fee-bps invariant is enforced via `logic::check_fee_bps_sum` (unit-tested).

fn create_pda_account<'a>(
    program_id: &Pubkey,
    payer: &AccountInfo<'a>,
    pda: &AccountInfo<'a>,
    system_program: &AccountInfo<'a>,
    seeds: &[&[u8]],
    space: usize,
    owner: &Pubkey,
) -> Result<(), ProgramError> {
    let rent = Rent::get()?;
    let lamports = rent.minimum_balance(space).max(1); // allocate at least 1 lamport for reliability
    let ix = system_instruction::create_account(payer.key, pda.key, lamports, space as u64, owner);
    invoke_signed(&ix, &[payer.clone(), pda.clone(), system_program.clone()], &[seeds])?;
    Ok(())
}

fn read_global_config(config_ai: &AccountInfo) -> Result<GlobalConfig, CurveError> {
    GlobalConfig::unpack_from_slice(&config_ai.data.borrow())
}

fn write_global_config(config_ai: &AccountInfo, cfg: &GlobalConfig) -> Result<(), CurveError> {
    cfg.pack_into_slice(&mut config_ai.data.borrow_mut())
}

fn read_curve_state(curve_ai: &AccountInfo) -> Result<CurveState, CurveError> {
    CurveState::unpack_from_slice(&curve_ai.data.borrow())
}

fn write_curve_state(curve_ai: &AccountInfo, s: &CurveState) -> Result<(), CurveError> {
    s.pack_into_slice(&mut curve_ai.data.borrow_mut())
}

fn unpack_mint(mint_ai: &AccountInfo) -> Result<SplMint, CurveError> {
    if *mint_ai.owner != spl_token::id() {
        return Err(CurveError::InvalidMint);
    }
    SplMint::unpack(&mint_ai.data.borrow()).map_err(|_| CurveError::InvalidMint)
}

fn unpack_token_account(ai: &AccountInfo) -> Result<SplAccount, CurveError> {
    if *ai.owner != spl_token::id() {
        return Err(CurveError::InvalidTokenAccount);
    }
    SplAccount::unpack(&ai.data.borrow()).map_err(|_| CurveError::InvalidTokenAccount)
}

/// initialize_config (tag=0)
/// Accounts:
/// 0. admin (signer, writable) — also pays for account creation
/// 1. config (writable) — PDA ["config"]
/// 2. system_program (readonly)
fn process_initialize_config(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    ix: InitializeConfigIx,
) -> ProgramResult {
    let mut it = accounts.iter();
    let admin = next_account_info(&mut it)?;
    let config_ai = next_account_info(&mut it)?;
    let system_program = next_account_info(&mut it)?;

    if !admin.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    assert_system_program(system_program)?;

    check_fee_bps_sum(ix.protocol_fee_bps, ix.creator_fee_bps)?;

    let (expected, bump) = derive_config_pda(program_id);
    if expected != *config_ai.key {
        return Err(CurveError::InvalidPda.into());
    }

    // Must be uninitialized (system-owned) to create.
    if *config_ai.owner == *program_id {
        return Err(CurveError::AlreadyInitialized.into());
    }
    if *config_ai.owner != solana_program::system_program::id() {
        return Err(CurveError::InvalidAccountOwner.into());
    }

    create_pda_account(
        program_id,
        admin,
        config_ai,
        system_program,
        &[CONFIG_SEED, &[bump]],
        GLOBAL_CONFIG_LEN,
        program_id,
    )?;

    let cfg = GlobalConfig {
        version: GLOBAL_CONFIG_VERSION,
        bump,
        admin: *admin.key,
        protocol_fee_recipient: ix.protocol_fee_recipient,
        protocol_fee_bps: ix.protocol_fee_bps,
        creator_fee_bps: ix.creator_fee_bps,
        paused: ix.paused,
    };

    write_global_config(config_ai, &cfg)?;
    Ok(())
}

/// update_config (tag=1)
/// Accounts:
/// 0. admin (signer, writable)
/// 1. config (writable) — PDA ["config"]
/// 2. system_program (readonly)
fn process_update_config(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    ix: UpdateConfigIx,
) -> ProgramResult {
    let mut it = accounts.iter();
    let admin = next_account_info(&mut it)?;
    let config_ai = next_account_info(&mut it)?;
    let system_program = next_account_info(&mut it)?;

    if !admin.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    assert_system_program(system_program)?;
    check_fee_bps_sum(ix.protocol_fee_bps, ix.creator_fee_bps)?;

    let (expected, _bump) = derive_config_pda(program_id);
    if expected != *config_ai.key {
        return Err(CurveError::InvalidPda.into());
    }
    if *config_ai.owner != *program_id {
        return Err(CurveError::InvalidAccountOwner.into());
    }

    let mut cfg = read_global_config(config_ai)?;
    if cfg.admin != *admin.key {
        return Err(CurveError::NotAuthorized.into());
    }

    cfg.protocol_fee_bps = ix.protocol_fee_bps;
    cfg.creator_fee_bps = ix.creator_fee_bps;
    cfg.protocol_fee_recipient = ix.protocol_fee_recipient;
    cfg.paused = ix.paused;

    write_global_config(config_ai, &cfg)?;
    Ok(())
}

/// initialize_curve (tag=2)
/// Accounts:
/// 0. payer (signer, writable)
/// 1. creator (signer)
/// 2. config (readonly) — PDA ["config"]
/// 3. mint (writable) — SPL mint, mintAuthority must be CurveState PDA
/// 4. curve_state (writable) — PDA ["curve", mint]
/// 5. sol_vault (writable) — PDA ["sol_vault", mint]
/// 6. vault_ata (writable) — ATA(owner=curve_state, mint=mint)
/// 7. system_program (readonly)
/// 8. token_program (readonly)
fn process_initialize_curve(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    ix: InitializeCurveIx,
) -> ProgramResult {
    let mut it = accounts.iter();
    let payer = next_account_info(&mut it)?;
    let creator = next_account_info(&mut it)?;
    let config_ai = next_account_info(&mut it)?;
    let mint_ai = next_account_info(&mut it)?;
    let curve_ai = next_account_info(&mut it)?;
    let sol_vault_ai = next_account_info(&mut it)?;
    let vault_ata_ai = next_account_info(&mut it)?;
    let system_program = next_account_info(&mut it)?;
    let token_program = next_account_info(&mut it)?;

    if !payer.is_signer || !creator.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    assert_system_program(system_program)?;
    assert_token_program(token_program)?;

    // Validate config PDA & owner.
    let (config_pda, _cfg_bump) = derive_config_pda(program_id);
    if config_pda != *config_ai.key {
        return Err(CurveError::InvalidPda.into());
    }
    if *config_ai.owner != *program_id {
        return Err(CurveError::InvalidAccountOwner.into());
    }

    let cfg = read_global_config(config_ai)?;
    check_fee_bps_sum(cfg.protocol_fee_bps, cfg.creator_fee_bps)?;

    // Validate curve PDA.
    let (curve_pda, curve_bump) = derive_curve_pda(program_id, mint_ai.key);
    if curve_pda != *curve_ai.key {
        return Err(CurveError::InvalidPda.into());
    }

    // Validate sol vault PDA.
    let (sol_vault_pda, sol_vault_bump) = derive_sol_vault_pda(program_id, mint_ai.key);
    if sol_vault_pda != *sol_vault_ai.key {
        return Err(CurveError::InvalidPda.into());
    }

    // Create curve_state PDA account.
    if *curve_ai.owner == *program_id {
        return Err(CurveError::AlreadyInitialized.into());
    }
    if *curve_ai.owner != solana_program::system_program::id() {
        return Err(CurveError::InvalidAccountOwner.into());
    }
    create_pda_account(
        program_id,
        payer,
        curve_ai,
        system_program,
        &[CURVE_SEED, mint_ai.key.as_ref(), &[curve_bump]],
        CURVE_STATE_LEN,
        program_id,
    )?;

    // Create sol_vault PDA account (space=0, owner=program).
    if *sol_vault_ai.owner == *program_id {
        return Err(CurveError::AlreadyInitialized.into());
    }
    if *sol_vault_ai.owner != solana_program::system_program::id() {
        return Err(CurveError::InvalidAccountOwner.into());
    }
    create_pda_account(
        program_id,
        payer,
        sol_vault_ai,
        system_program,
        &[SOL_VAULT_SEED, mint_ai.key.as_ref(), &[sol_vault_bump]],
        0,
        program_id,
    )?;

    // Validate SPL mint matches instruction and has correct authority.
    let mint = unpack_mint(mint_ai)?;
    if mint.decimals != ix.decimals {
        return Err(CurveError::InvalidMint.into());
    }
    if mint.supply != 0 {
        return Err(CurveError::InvalidMint.into());
    }
    match mint.mint_authority {
        solana_program::program_option::COption::Some(auth) if auth == *curve_ai.key => {}
        _ => return Err(CurveError::InvalidMintAuthority.into()),
    }

    // Validate vault ATA (must already exist).
    let expected_vault_ata = get_associated_token_address(curve_ai.key, mint_ai.key);
    if expected_vault_ata != *vault_ata_ai.key {
        return Err(CurveError::InvalidVaultAta.into());
    }
    let vault_ata = unpack_token_account(vault_ata_ai)?;
    if vault_ata.owner != *curve_ai.key {
        return Err(CurveError::InvalidVaultOwner.into());
    }
    if vault_ata.mint != *mint_ai.key {
        return Err(CurveError::InvalidVaultAta.into());
    }
    if vault_ata.amount != 0 {
        return Err(CurveError::InvalidVaultAta.into());
    }

    // Enforce whole-token supply alignment (auditability / deterministic math).
    let scale = math::pow10(ix.decimals)?;
    if ix.total_supply_raw % scale != 0 {
        return Err(CurveError::InvalidAmount.into());
    }

    let curve = CurveState {
        version: CURVE_STATE_VERSION,
        bump: curve_bump,
        config: *config_ai.key,
        mint: *mint_ai.key,
        creator: *creator.key,
        decimals: ix.decimals,
        total_supply_raw: ix.total_supply_raw,
        sold_supply_raw: 0,
        base_price_lamports: ix.base_price_lamports,
        slope_lamports: ix.slope_lamports,
        start_ts: ix.start_ts,
        anti_snipe_end_ts: ix.anti_snipe_end_ts,
        anti_snipe_max_buy_lamports: ix.anti_snipe_max_buy_lamports,
    };
    write_curve_state(curve_ai, &curve)?;

    // Mint total supply into the vault ATA (authority = CurveState PDA).
    let mint_to_ix = spl_token::instruction::mint_to(
        token_program.key,
        mint_ai.key,
        vault_ata_ai.key,
        curve_ai.key,
        &[],
        ix.total_supply_raw,
    )
    .map_err(|_| ProgramError::InvalidInstructionData)?;
    invoke_signed(
        &mint_to_ix,
        &[mint_ai.clone(), vault_ata_ai.clone(), curve_ai.clone(), token_program.clone()],
        &[&[CURVE_SEED, mint_ai.key.as_ref(), &[curve_bump]]],
    )?;

    // Revoke mint authority to enforce fixed supply.
    let set_auth_ix = spl_token::instruction::set_authority(
        token_program.key,
        mint_ai.key,
        None,
        spl_token::instruction::AuthorityType::MintTokens,
        curve_ai.key,
        &[],
    )
    .map_err(|_| ProgramError::InvalidInstructionData)?;
    invoke_signed(
        &set_auth_ix,
        &[mint_ai.clone(), curve_ai.clone(), token_program.clone()],
        &[&[CURVE_SEED, mint_ai.key.as_ref(), &[curve_bump]]],
    )?;

    Ok(())
}

/// buy_exact_in (tag=3)
/// Accounts:
/// 0. user (signer, writable)
/// 1. config (readonly) — PDA ["config"]
/// 2. mint (readonly)
/// 3. curve_state (writable) — PDA ["curve", mint]
/// 4. sol_vault (writable) — PDA ["sol_vault", mint]
/// 5. vault_ata (writable) — ATA(owner=curve_state, mint=mint)
/// 6. user_ata (writable) — ATA(owner=user, mint=mint)
/// 7. protocol_fee_recipient (writable) — must equal config.protocol_fee_recipient
/// 8. creator_fee_recipient (writable) — must equal curve_state.creator
/// 9. system_program (readonly)
/// 10. token_program (readonly)
fn process_buy_exact_in(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    ix: BuyExactInIx,
) -> ProgramResult {
    let mut it = accounts.iter();
    let user = next_account_info(&mut it)?;
    let config_ai = next_account_info(&mut it)?;
    let mint_ai = next_account_info(&mut it)?;
    let curve_ai = next_account_info(&mut it)?;
    let sol_vault_ai = next_account_info(&mut it)?;
    let vault_ata_ai = next_account_info(&mut it)?;
    let user_ata_ai = next_account_info(&mut it)?;
    let protocol_fee_recipient_ai = next_account_info(&mut it)?;
    let creator_fee_recipient_ai = next_account_info(&mut it)?;
    let system_program = next_account_info(&mut it)?;
    let token_program = next_account_info(&mut it)?;

    if !user.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    assert_system_program(system_program)?;
    assert_token_program(token_program)?;

    // PDAs.
    let (config_pda, _cfg_bump) = derive_config_pda(program_id);
    if config_pda != *config_ai.key {
        return Err(CurveError::InvalidPda.into());
    }
    let (curve_pda, curve_bump) = derive_curve_pda(program_id, mint_ai.key);
    if curve_pda != *curve_ai.key {
        return Err(CurveError::InvalidPda.into());
    }
    let (sol_vault_pda, _sv_bump) = derive_sol_vault_pda(program_id, mint_ai.key);
    if sol_vault_pda != *sol_vault_ai.key {
        return Err(CurveError::InvalidPda.into());
    }
    if *config_ai.owner != *program_id || *curve_ai.owner != *program_id || *sol_vault_ai.owner != *program_id {
        return Err(CurveError::InvalidAccountOwner.into());
    }

    let cfg = read_global_config(config_ai)?;
    if cfg.paused {
        return Err(CurveError::Paused.into());
    }
    check_fee_bps_sum(cfg.protocol_fee_bps, cfg.creator_fee_bps)?;
    if cfg.protocol_fee_recipient != *protocol_fee_recipient_ai.key {
        return Err(CurveError::InvalidFeeRecipient.into());
    }

    let mut curve = read_curve_state(curve_ai)?;
    if curve.config != *config_ai.key || curve.mint != *mint_ai.key {
        return Err(CurveError::InvalidAccountData.into());
    }
    if curve.creator != *creator_fee_recipient_ai.key {
        return Err(CurveError::InvalidFeeRecipient.into());
    }

    // Start/anti-snipe gates (pure logic helper for testability).
    let now = Clock::get()?.unix_timestamp;
    check_buy_time_gates(
        now,
        curve.start_ts,
        curve.anti_snipe_end_ts,
        curve.anti_snipe_max_buy_lamports,
        ix.lamports_in,
    )?;

    // Validate vault ATA and user ATA.
    let expected_vault_ata = get_associated_token_address(curve_ai.key, mint_ai.key);
    if expected_vault_ata != *vault_ata_ai.key {
        return Err(CurveError::InvalidVaultAta.into());
    }
    let vault_ata = unpack_token_account(vault_ata_ai)?;
    if vault_ata.owner != *curve_ai.key || vault_ata.mint != *mint_ai.key {
        return Err(CurveError::InvalidVaultAta.into());
    }

    let user_ata = unpack_token_account(user_ata_ai)?;
    if user_ata.owner != *user.key || user_ata.mint != *mint_ai.key {
        return Err(CurveError::InvalidUserAta.into());
    }

    // Quote deterministically (whole tokens only).
    let quote = math::quote_buy_exact_in(
        curve.decimals,
        curve.base_price_lamports,
        curve.slope_lamports,
        curve.sold_supply_raw,
        curve.total_supply_raw,
        cfg.protocol_fee_bps,
        cfg.creator_fee_bps,
        ix.lamports_in,
    )?;

    // Slippage check (raw units).
    check_buy_slippage(quote.tokens_out_raw, ix.min_tokens_out_raw)?;

    // Invariant: sold_supply_raw <= total_supply_raw (pre-check).
    if curve.sold_supply_raw > curve.total_supply_raw {
        return Err(CurveError::InvalidAccountData.into());
    }

    // Ensure vault actually has the tokens we're about to transfer.
    if vault_ata.amount < quote.tokens_out_raw {
        return Err(CurveError::InsufficientVaultTokens.into());
    }

    // 1) User pays curve cost into sol_vault.
    let pay_cost_ix = system_instruction::transfer(user.key, sol_vault_ai.key, quote.cost_lamports);
    invoke(
        &pay_cost_ix,
        &[user.clone(), sol_vault_ai.clone(), system_program.clone()],
    )?;

    // 2) User pays fees directly to fee recipients (total spend <= lamports_in max).
    if quote.protocol_fee_lamports > 0 {
        let ix_pf = system_instruction::transfer(
            user.key,
            protocol_fee_recipient_ai.key,
            quote.protocol_fee_lamports,
        );
        invoke(
            &ix_pf,
            &[
                user.clone(),
                protocol_fee_recipient_ai.clone(),
                system_program.clone(),
            ],
        )?;
    }
    if quote.creator_fee_lamports > 0 {
        let ix_cf = system_instruction::transfer(
            user.key,
            creator_fee_recipient_ai.key,
            quote.creator_fee_lamports,
        );
        invoke(
            &ix_cf,
            &[
                user.clone(),
                creator_fee_recipient_ai.clone(),
                system_program.clone(),
            ],
        )?;
    }

    // 3) Transfer tokens from vault ATA to user's ATA (authority = CurveState PDA).
    let transfer_ix = spl_token::instruction::transfer(
        token_program.key,
        vault_ata_ai.key,
        user_ata_ai.key,
        curve_ai.key,
        &[],
        quote.tokens_out_raw,
    )
    .map_err(|_| ProgramError::InvalidInstructionData)?;
    invoke_signed(
        &transfer_ix,
        &[
            vault_ata_ai.clone(),
            user_ata_ai.clone(),
            curve_ai.clone(),
            token_program.clone(),
        ],
        &[&[CURVE_SEED, mint_ai.key.as_ref(), &[curve_bump]]],
    )?;

    // Update sold_supply_raw (invariant enforced explicitly).
    curve.sold_supply_raw = curve
        .sold_supply_raw
        .checked_add(quote.tokens_out_raw)
        .ok_or(CurveError::MathOverflow)?;
    if curve.sold_supply_raw > curve.total_supply_raw {
        return Err(CurveError::InvalidAccountData.into());
    }
    write_curve_state(curve_ai, &curve)?;

    Ok(())
}

/// sell_exact_in (tag=4)
/// Accounts: same as buy_exact_in
fn process_sell_exact_in(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    ix: SellExactInIx,
) -> ProgramResult {
    let mut it = accounts.iter();
    let user = next_account_info(&mut it)?;
    let config_ai = next_account_info(&mut it)?;
    let mint_ai = next_account_info(&mut it)?;
    let curve_ai = next_account_info(&mut it)?;
    let sol_vault_ai = next_account_info(&mut it)?;
    let vault_ata_ai = next_account_info(&mut it)?;
    let user_ata_ai = next_account_info(&mut it)?;
    let protocol_fee_recipient_ai = next_account_info(&mut it)?;
    let creator_fee_recipient_ai = next_account_info(&mut it)?;
    let system_program = next_account_info(&mut it)?;
    let token_program = next_account_info(&mut it)?;

    if !user.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    assert_system_program(system_program)?;
    assert_token_program(token_program)?;

    // PDAs.
    let (config_pda, _cfg_bump) = derive_config_pda(program_id);
    if config_pda != *config_ai.key {
        return Err(CurveError::InvalidPda.into());
    }
    let (curve_pda, _curve_bump) = derive_curve_pda(program_id, mint_ai.key);
    if curve_pda != *curve_ai.key {
        return Err(CurveError::InvalidPda.into());
    }
    let (sol_vault_pda, _sv_bump) = derive_sol_vault_pda(program_id, mint_ai.key);
    if sol_vault_pda != *sol_vault_ai.key {
        return Err(CurveError::InvalidPda.into());
    }
    if *config_ai.owner != *program_id || *curve_ai.owner != *program_id || *sol_vault_ai.owner != *program_id {
        return Err(CurveError::InvalidAccountOwner.into());
    }

    let cfg = read_global_config(config_ai)?;
    if cfg.paused {
        return Err(CurveError::Paused.into());
    }
    check_fee_bps_sum(cfg.protocol_fee_bps, cfg.creator_fee_bps)?;
    if cfg.protocol_fee_recipient != *protocol_fee_recipient_ai.key {
        return Err(CurveError::InvalidFeeRecipient.into());
    }

    let mut curve = read_curve_state(curve_ai)?;
    if curve.config != *config_ai.key || curve.mint != *mint_ai.key {
        return Err(CurveError::InvalidAccountData.into());
    }
    if curve.creator != *creator_fee_recipient_ai.key {
        return Err(CurveError::InvalidFeeRecipient.into());
    }

    // Validate vault ATA and user ATA.
    let expected_vault_ata = get_associated_token_address(curve_ai.key, mint_ai.key);
    if expected_vault_ata != *vault_ata_ai.key {
        return Err(CurveError::InvalidVaultAta.into());
    }
    let vault_ata = unpack_token_account(vault_ata_ai)?;
    if vault_ata.owner != *curve_ai.key || vault_ata.mint != *mint_ai.key {
        return Err(CurveError::InvalidVaultAta.into());
    }

    let user_ata = unpack_token_account(user_ata_ai)?;
    if user_ata.owner != *user.key || user_ata.mint != *mint_ai.key {
        return Err(CurveError::InvalidUserAta.into());
    }
    if user_ata.amount < ix.tokens_in_raw {
        return Err(CurveError::InvalidAmount.into());
    }

    // Quote deterministically (whole tokens only).
    let quote = math::quote_sell_exact_in(
        curve.decimals,
        curve.base_price_lamports,
        curve.slope_lamports,
        curve.sold_supply_raw,
        cfg.protocol_fee_bps,
        cfg.creator_fee_bps,
        ix.tokens_in_raw,
    )?;

    // Slippage check uses net amount to user.
    check_sell_slippage(quote.user_receives_lamports, ix.min_lamports_out)?;

    // Invariant: sold_supply_raw <= total_supply_raw.
    if curve.sold_supply_raw > curve.total_supply_raw {
        return Err(CurveError::InvalidAccountData.into());
    }
    if ix.tokens_in_raw > curve.sold_supply_raw {
        return Err(CurveError::InvalidAmount.into());
    }

    // SOL vault collateral check (must be able to pay the gross refund).
    let vault_lamports = **sol_vault_ai.lamports.borrow();
    if vault_lamports < quote.refund_lamports {
        return Err(CurveError::InsufficientCollateral.into());
    }

    // 1) Transfer tokens from user ATA to vault ATA (authority = user).
    let transfer_ix = spl_token::instruction::transfer(
        token_program.key,
        user_ata_ai.key,
        vault_ata_ai.key,
        user.key,
        &[],
        quote.tokens_in_raw,
    )
    .map_err(|_| ProgramError::InvalidInstructionData)?;
    invoke(
        &transfer_ix,
        &[
            user_ata_ai.clone(),
            vault_ata_ai.clone(),
            user.clone(),
            token_program.clone(),
        ],
    )?;

    // 2) Pay refund from SOL vault, routing fees from within the gross refund.
    {
        // Debit the gross refund from sol_vault.
        let mut sol_vault_lamports = sol_vault_ai.try_borrow_mut_lamports()?;
        *sol_vault_lamports = sol_vault_lamports
            .checked_sub(quote.refund_lamports)
            .ok_or(CurveError::MathOverflow)?;
    }
    {
        let mut user_lamports = user.try_borrow_mut_lamports()?;
        *user_lamports = user_lamports
            .checked_add(quote.user_receives_lamports)
            .ok_or(CurveError::MathOverflow)?;
    }
    if quote.protocol_fee_lamports > 0 {
        let mut pf_lamports = protocol_fee_recipient_ai.try_borrow_mut_lamports()?;
        *pf_lamports = pf_lamports
            .checked_add(quote.protocol_fee_lamports)
            .ok_or(CurveError::MathOverflow)?;
    }
    if quote.creator_fee_lamports > 0 {
        let mut cf_lamports = creator_fee_recipient_ai.try_borrow_mut_lamports()?;
        *cf_lamports = cf_lamports
            .checked_add(quote.creator_fee_lamports)
            .ok_or(CurveError::MathOverflow)?;
    }

    // Update sold_supply_raw (explicit invariant check).
    curve.sold_supply_raw = curve
        .sold_supply_raw
        .checked_sub(quote.tokens_in_raw)
        .ok_or(CurveError::MathOverflow)?;
    if curve.sold_supply_raw > curve.total_supply_raw {
        return Err(CurveError::InvalidAccountData.into());
    }
    write_curve_state(curve_ai, &curve)?;

    Ok(())
}

/// close_curve (tag=5) — optional.
///
/// We implement a safe, auditable close:
/// - Only creator OR config.admin can close.
/// - Requires sold_supply_raw == 0 (no tokens outside the vault).
/// - Transfers remaining vault tokens to destination ATA (owned by destination),
///   then closes the vault ATA and drains SOL vault + curve_state lamports to destination.
///
/// Accounts:
/// 0. authority (signer, writable) — creator or admin
/// 1. config (readonly) — PDA ["config"]
/// 2. mint (readonly)
/// 3. curve_state (writable) — PDA ["curve", mint]
/// 4. sol_vault (writable) — PDA ["sol_vault", mint]
/// 5. vault_ata (writable) — ATA(owner=curve_state, mint=mint)
/// 6. destination (writable) — receives SOL + rent
/// 7. destination_ata (writable) — token account for mint owned by destination
/// 8. token_program (readonly)
fn process_close_curve(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    _ix: CloseCurveIx,
) -> ProgramResult {
    let mut it = accounts.iter();
    let authority = next_account_info(&mut it)?;
    let config_ai = next_account_info(&mut it)?;
    let mint_ai = next_account_info(&mut it)?;
    let curve_ai = next_account_info(&mut it)?;
    let sol_vault_ai = next_account_info(&mut it)?;
    let vault_ata_ai = next_account_info(&mut it)?;
    let destination = next_account_info(&mut it)?;
    let destination_ata_ai = next_account_info(&mut it)?;
    let token_program = next_account_info(&mut it)?;

    if !authority.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    assert_token_program(token_program)?;

    // PDAs.
    let (config_pda, _cfg_bump) = derive_config_pda(program_id);
    if config_pda != *config_ai.key {
        return Err(CurveError::InvalidPda.into());
    }
    let (curve_pda, curve_bump) = derive_curve_pda(program_id, mint_ai.key);
    if curve_pda != *curve_ai.key {
        return Err(CurveError::InvalidPda.into());
    }
    let (sol_vault_pda, _sv_bump) = derive_sol_vault_pda(program_id, mint_ai.key);
    if sol_vault_pda != *sol_vault_ai.key {
        return Err(CurveError::InvalidPda.into());
    }
    if *config_ai.owner != *program_id || *curve_ai.owner != *program_id || *sol_vault_ai.owner != *program_id {
        return Err(CurveError::InvalidAccountOwner.into());
    }

    let cfg = read_global_config(config_ai)?;
    let curve = read_curve_state(curve_ai)?;

    // Auth: creator OR admin.
    if *authority.key != curve.creator && *authority.key != cfg.admin {
        return Err(CurveError::NotAuthorized.into());
    }

    // Only close when nothing is sold out of the vault.
    if curve.sold_supply_raw != 0 {
        return Err(CurveError::InvalidAmount.into());
    }

    // Validate vault ATA.
    let expected_vault_ata = get_associated_token_address(curve_ai.key, mint_ai.key);
    if expected_vault_ata != *vault_ata_ai.key {
        return Err(CurveError::InvalidVaultAta.into());
    }
    let vault_ata = unpack_token_account(vault_ata_ai)?;
    if vault_ata.owner != *curve_ai.key || vault_ata.mint != *mint_ai.key {
        return Err(CurveError::InvalidVaultAta.into());
    }

    // Destination ATA must be for this mint and owned by destination.
    let dest_ata = unpack_token_account(destination_ata_ai)?;
    if dest_ata.owner != *destination.key || dest_ata.mint != *mint_ai.key {
        return Err(CurveError::InvalidTokenAccount.into());
    }

    // Transfer any remaining tokens from vault -> destination, then close vault ATA.
    if vault_ata.amount > 0 {
        let transfer_ix = spl_token::instruction::transfer(
            token_program.key,
            vault_ata_ai.key,
            destination_ata_ai.key,
            curve_ai.key,
            &[],
            vault_ata.amount,
        )
        .map_err(|_| ProgramError::InvalidInstructionData)?;
        invoke_signed(
            &transfer_ix,
            &[
                vault_ata_ai.clone(),
                destination_ata_ai.clone(),
                curve_ai.clone(),
                token_program.clone(),
            ],
            &[&[CURVE_SEED, mint_ai.key.as_ref(), &[curve_bump]]],
        )?;
    }

    let close_vault_ix = spl_token::instruction::close_account(
        token_program.key,
        vault_ata_ai.key,
        destination.key,
        curve_ai.key,
        &[],
    )
    .map_err(|_| ProgramError::InvalidInstructionData)?;
    invoke_signed(
        &close_vault_ix,
        &[
            vault_ata_ai.clone(),
            destination.clone(),
            curve_ai.clone(),
            token_program.clone(),
        ],
        &[&[CURVE_SEED, mint_ai.key.as_ref(), &[curve_bump]]],
    )?;

    // Drain SOL vault to destination.
    let sol_vault_lamports = **sol_vault_ai.lamports.borrow();
    if sol_vault_lamports > 0 {
        **sol_vault_ai.try_borrow_mut_lamports()? = 0;
        **destination.try_borrow_mut_lamports()? = destination
            .lamports()
            .checked_add(sol_vault_lamports)
            .ok_or(CurveError::MathOverflow)?;
    }

    // Close curve_state (drain lamports + zero data).
    let curve_lamports = **curve_ai.lamports.borrow();
    if curve_lamports > 0 {
        **curve_ai.try_borrow_mut_lamports()? = 0;
        **destination.try_borrow_mut_lamports()? = destination
            .lamports()
            .checked_add(curve_lamports)
            .ok_or(CurveError::MathOverflow)?;
    }
    curve_ai.data.borrow_mut().fill(0);

    msg!("Curve closed");
    Ok(())
}


