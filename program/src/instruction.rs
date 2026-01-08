use solana_program::pubkey::Pubkey;

use crate::error::CurveError;

fn require_len(data: &[u8], need: usize) -> Result<(), CurveError> {
    if data.len() < need {
        return Err(CurveError::InvalidInstruction);
    }
    Ok(())
}

fn read_u8(data: &[u8], off: &mut usize) -> Result<u8, CurveError> {
    require_len(data, *off + 1)?;
    let v = data[*off];
    *off += 1;
    Ok(v)
}

fn read_u16_le(data: &[u8], off: &mut usize) -> Result<u16, CurveError> {
    require_len(data, *off + 2)?;
    let v = u16::from_le_bytes([data[*off], data[*off + 1]]);
    *off += 2;
    Ok(v)
}

fn read_u64_le(data: &[u8], off: &mut usize) -> Result<u64, CurveError> {
    require_len(data, *off + 8)?;
    let mut b = [0u8; 8];
    b.copy_from_slice(&data[*off..*off + 8]);
    *off += 8;
    Ok(u64::from_le_bytes(b))
}

fn read_i64_le(data: &[u8], off: &mut usize) -> Result<i64, CurveError> {
    require_len(data, *off + 8)?;
    let mut b = [0u8; 8];
    b.copy_from_slice(&data[*off..*off + 8]);
    *off += 8;
    Ok(i64::from_le_bytes(b))
}

fn read_pubkey(data: &[u8], off: &mut usize) -> Result<Pubkey, CurveError> {
    require_len(data, *off + 32)?;
    let pk = Pubkey::new_from_array(
        data[*off..*off + 32]
            .try_into()
            .map_err(|_| CurveError::InvalidInstruction)?,
    );
    *off += 32;
    Ok(pk)
}

pub const TAG_INITIALIZE_CONFIG: u8 = 0;
pub const TAG_UPDATE_CONFIG: u8 = 1;
pub const TAG_INITIALIZE_CURVE: u8 = 2;
pub const TAG_BUY_EXACT_IN: u8 = 3;
pub const TAG_SELL_EXACT_IN: u8 = 4;
pub const TAG_CLOSE_CURVE: u8 = 5;

/// High-level instruction enum for tag routing tests and clean dispatch.
#[derive(Clone, Copy, Debug)]
pub enum CurveInstruction {
    InitializeConfig(InitializeConfigIx),
    UpdateConfig(UpdateConfigIx),
    InitializeCurve(InitializeCurveIx),
    BuyExactIn(BuyExactInIx),
    SellExactIn(SellExactInIx),
    CloseCurve(CloseCurveIx),
}

/// Dispatch parser: routes based on the first tag byte.
pub fn parse_any(data: &[u8]) -> Result<CurveInstruction, CurveError> {
    let (tag, _) = data.split_first().ok_or(CurveError::InvalidInstruction)?;
    match *tag {
        TAG_INITIALIZE_CONFIG => Ok(CurveInstruction::InitializeConfig(parse_initialize_config(data)?)),
        TAG_UPDATE_CONFIG => Ok(CurveInstruction::UpdateConfig(parse_update_config(data)?)),
        TAG_INITIALIZE_CURVE => Ok(CurveInstruction::InitializeCurve(parse_initialize_curve(data)?)),
        TAG_BUY_EXACT_IN => Ok(CurveInstruction::BuyExactIn(parse_buy_exact_in(data)?)),
        TAG_SELL_EXACT_IN => Ok(CurveInstruction::SellExactIn(parse_sell_exact_in(data)?)),
        TAG_CLOSE_CURVE => Ok(CurveInstruction::CloseCurve(parse_close_curve(data)?)),
        _ => Err(CurveError::InvalidInstruction),
    }
}

/// initialize_config (tag=0)
/// - u16 protocol_fee_bps
/// - u16 creator_fee_bps
/// - [32] protocol_fee_recipient
/// - u8 paused
#[derive(Clone, Copy, Debug)]
pub struct InitializeConfigIx {
    pub protocol_fee_bps: u16,
    pub creator_fee_bps: u16,
    pub protocol_fee_recipient: Pubkey,
    pub paused: bool,
}

pub fn parse_initialize_config(data: &[u8]) -> Result<InitializeConfigIx, CurveError> {
    let mut off = 0usize;
    let tag = read_u8(data, &mut off)?;
    if tag != TAG_INITIALIZE_CONFIG {
        return Err(CurveError::InvalidInstruction);
    }
    let protocol_fee_bps = read_u16_le(data, &mut off)?;
    let creator_fee_bps = read_u16_le(data, &mut off)?;
    let protocol_fee_recipient = read_pubkey(data, &mut off)?;
    let paused = read_u8(data, &mut off)? != 0;
    Ok(InitializeConfigIx {
        protocol_fee_bps,
        creator_fee_bps,
        protocol_fee_recipient,
        paused,
    })
}

/// update_config (tag=1) — same layout as initialize_config
pub type UpdateConfigIx = InitializeConfigIx;

pub fn parse_update_config(data: &[u8]) -> Result<UpdateConfigIx, CurveError> {
    let mut off = 0usize;
    let tag = read_u8(data, &mut off)?;
    if tag != TAG_UPDATE_CONFIG {
        return Err(CurveError::InvalidInstruction);
    }
    let protocol_fee_bps = read_u16_le(data, &mut off)?;
    let creator_fee_bps = read_u16_le(data, &mut off)?;
    let protocol_fee_recipient = read_pubkey(data, &mut off)?;
    let paused = read_u8(data, &mut off)? != 0;
    Ok(UpdateConfigIx {
        protocol_fee_bps,
        creator_fee_bps,
        protocol_fee_recipient,
        paused,
    })
}

/// initialize_curve (tag=2)
/// - u8  decimals
/// - u64 total_supply_raw
/// - u64 base_price_lamports
/// - u64 slope_lamports
/// - i64 start_ts
/// - i64 anti_snipe_end_ts
/// - u64 anti_snipe_max_buy_lamports
#[derive(Clone, Copy, Debug)]
pub struct InitializeCurveIx {
    pub decimals: u8,
    pub total_supply_raw: u64,
    pub base_price_lamports: u64,
    pub slope_lamports: u64,
    pub start_ts: i64,
    pub anti_snipe_end_ts: i64,
    pub anti_snipe_max_buy_lamports: u64,
}

pub fn parse_initialize_curve(data: &[u8]) -> Result<InitializeCurveIx, CurveError> {
    let mut off = 0usize;
    let tag = read_u8(data, &mut off)?;
    if tag != TAG_INITIALIZE_CURVE {
        return Err(CurveError::InvalidInstruction);
    }
    let decimals = read_u8(data, &mut off)?;
    let total_supply_raw = read_u64_le(data, &mut off)?;
    let base_price_lamports = read_u64_le(data, &mut off)?;
    let slope_lamports = read_u64_le(data, &mut off)?;
    let start_ts = read_i64_le(data, &mut off)?;
    let anti_snipe_end_ts = read_i64_le(data, &mut off)?;
    let anti_snipe_max_buy_lamports = read_u64_le(data, &mut off)?;
    Ok(InitializeCurveIx {
        decimals,
        total_supply_raw,
        base_price_lamports,
        slope_lamports,
        start_ts,
        anti_snipe_end_ts,
        anti_snipe_max_buy_lamports,
    })
}

/// buy_exact_in (tag=3)
/// - u64 lamports_in (max total spend, includes fees)
/// - u64 min_tokens_out_raw
#[derive(Clone, Copy, Debug)]
pub struct BuyExactInIx {
    pub lamports_in: u64,
    pub min_tokens_out_raw: u64,
}

pub fn parse_buy_exact_in(data: &[u8]) -> Result<BuyExactInIx, CurveError> {
    let mut off = 0usize;
    let tag = read_u8(data, &mut off)?;
    if tag != TAG_BUY_EXACT_IN {
        return Err(CurveError::InvalidInstruction);
    }
    let lamports_in = read_u64_le(data, &mut off)?;
    let min_tokens_out_raw = read_u64_le(data, &mut off)?;
    Ok(BuyExactInIx {
        lamports_in,
        min_tokens_out_raw,
    })
}

/// sell_exact_in (tag=4)
/// - u64 tokens_in_raw
/// - u64 min_lamports_out (net to user)
#[derive(Clone, Copy, Debug)]
pub struct SellExactInIx {
    pub tokens_in_raw: u64,
    pub min_lamports_out: u64,
}

pub fn parse_sell_exact_in(data: &[u8]) -> Result<SellExactInIx, CurveError> {
    let mut off = 0usize;
    let tag = read_u8(data, &mut off)?;
    if tag != TAG_SELL_EXACT_IN {
        return Err(CurveError::InvalidInstruction);
    }
    let tokens_in_raw = read_u64_le(data, &mut off)?;
    let min_lamports_out = read_u64_le(data, &mut off)?;
    Ok(SellExactInIx {
        tokens_in_raw,
        min_lamports_out,
    })
}

/// close_curve (tag=5) — no additional data
#[derive(Clone, Copy, Debug)]
pub struct CloseCurveIx;

pub fn parse_close_curve(data: &[u8]) -> Result<CloseCurveIx, CurveError> {
    let mut off = 0usize;
    let tag = read_u8(data, &mut off)?;
    if tag != TAG_CLOSE_CURVE {
        return Err(CurveError::InvalidInstruction);
    }
    Ok(CloseCurveIx)
}


