//! Pure validation helpers used by the instruction processors.
//!
//! These are kept side-effect-free so they can be unit tested with `cargo test`
//! without requiring a bank/validator.

use crate::error::CurveError;

pub fn check_fee_bps_sum(protocol_fee_bps: u16, creator_fee_bps: u16) -> Result<(), CurveError> {
    let sum = (protocol_fee_bps as u32) + (creator_fee_bps as u32);
    if sum > 10_000 {
        return Err(CurveError::FeesTooHigh);
    }
    Ok(())
}

pub fn check_buy_slippage(tokens_out_raw: u64, min_tokens_out_raw: u64) -> Result<(), CurveError> {
    if tokens_out_raw < min_tokens_out_raw {
        return Err(CurveError::SlippageExceeded);
    }
    Ok(())
}

pub fn check_sell_slippage(user_receives_lamports: u64, min_lamports_out: u64) -> Result<(), CurveError> {
    if user_receives_lamports < min_lamports_out {
        return Err(CurveError::SlippageExceeded);
    }
    Ok(())
}

/// Start/anti-snipe enforcement for buys.
///
/// - If start_ts != 0, require now >= start_ts.
/// - If anti_snipe_end_ts != 0 and now < anti_snipe_end_ts and cap != 0, require lamports_in <= cap.
pub fn check_buy_time_gates(
    now: i64,
    start_ts: i64,
    anti_snipe_end_ts: i64,
    anti_snipe_max_buy_lamports: u64,
    lamports_in: u64,
) -> Result<(), CurveError> {
    if start_ts != 0 && now < start_ts {
        return Err(CurveError::NotStarted);
    }

    if anti_snipe_end_ts != 0
        && now < anti_snipe_end_ts
        && anti_snipe_max_buy_lamports != 0
        && lamports_in > anti_snipe_max_buy_lamports
    {
        return Err(CurveError::AntiSnipeLimit);
    }

    Ok(())
}


