use crate::error::CurveError;

/// pow10(decimals) as u64 (decimals constrained to 0..18).
pub fn pow10(decimals: u8) -> Result<u64, CurveError> {
    if decimals > 18 {
        return Err(CurveError::InvalidAmount);
    }
    let mut x: u128 = 1;
    for _ in 0..decimals {
        x = x
            .checked_mul(10)
            .ok_or(CurveError::MathOverflow)?;
    }
    Ok(x as u64)
}

fn fee(amount: u64, bps: u16) -> Result<u64, CurveError> {
    let v = (amount as u128)
        .checked_mul(bps as u128)
        .ok_or(CurveError::MathOverflow)?
        / 10_000u128;
    Ok(v as u64)
}

pub fn fee_breakdown(
    amount: u64,
    protocol_fee_bps: u16,
    creator_fee_bps: u16,
) -> Result<(u64, u64, u64), CurveError> {
    let protocol = fee(amount, protocol_fee_bps)?;
    let creator = fee(amount, creator_fee_bps)?;
    let total = protocol
        .checked_add(creator)
        .ok_or(CurveError::MathOverflow)?;
    Ok((protocol, creator, total))
}

/// Cost to buy d whole tokens from sold supply s (both in whole tokens).
///
/// IMPORTANT: Matches the TS implementation rounding:
/// slope_part = slope * (diff / 2), not (slope * diff) / 2.
pub fn cost_to_buy_whole(
    base_price_lamports: u64,
    slope_lamports: u64,
    sold_supply_whole: u64,
    tokens_out_whole: u64,
) -> Result<u64, CurveError> {
    if tokens_out_whole == 0 {
        return Err(CurveError::InvalidAmount);
    }

    let s = sold_supply_whole as u128;
    let d = tokens_out_whole as u128;

    let base_cost = (base_price_lamports as u128)
        .checked_mul(d)
        .ok_or(CurveError::MathOverflow)?;

    let sp = s
        .checked_add(d)
        .ok_or(CurveError::MathOverflow)?;
    let diff = sp
        .checked_mul(sp)
        .ok_or(CurveError::MathOverflow)?
        .checked_sub(
            s.checked_mul(s)
                .ok_or(CurveError::MathOverflow)?,
        )
        .ok_or(CurveError::MathOverflow)?;

    let diff_div2 = diff / 2u128;
    let slope_part = (slope_lamports as u128)
        .checked_mul(diff_div2)
        .ok_or(CurveError::MathOverflow)?;

    let cost = base_cost
        .checked_add(slope_part)
        .ok_or(CurveError::MathOverflow)?;
    if cost > u64::MAX as u128 {
        return Err(CurveError::MathOverflow);
    }
    Ok(cost as u64)
}

/// Refund for selling d whole tokens back to the curve from sold supply s.
///
/// IMPORTANT: Matches the TS implementation rounding.
pub fn refund_for_sell_whole(
    base_price_lamports: u64,
    slope_lamports: u64,
    sold_supply_whole: u64,
    tokens_in_whole: u64,
) -> Result<u64, CurveError> {
    if tokens_in_whole == 0 {
        return Err(CurveError::InvalidAmount);
    }
    if tokens_in_whole > sold_supply_whole {
        return Err(CurveError::InvalidAmount);
    }

    let s = sold_supply_whole as u128;
    let d = tokens_in_whole as u128;

    let base_refund = (base_price_lamports as u128)
        .checked_mul(d)
        .ok_or(CurveError::MathOverflow)?;

    let smd = s
        .checked_sub(d)
        .ok_or(CurveError::MathOverflow)?;
    let diff = s
        .checked_mul(s)
        .ok_or(CurveError::MathOverflow)?
        .checked_sub(
            smd.checked_mul(smd)
                .ok_or(CurveError::MathOverflow)?,
        )
        .ok_or(CurveError::MathOverflow)?;

    let diff_div2 = diff / 2u128;
    let slope_part = (slope_lamports as u128)
        .checked_mul(diff_div2)
        .ok_or(CurveError::MathOverflow)?;

    let refund = base_refund
        .checked_add(slope_part)
        .ok_or(CurveError::MathOverflow)?;
    if refund > u64::MAX as u128 {
        return Err(CurveError::MathOverflow);
    }
    Ok(refund as u64)
}

#[derive(Clone, Copy, Debug)]
pub struct BuyQuote {
    pub tokens_out_whole: u64,
    pub tokens_out_raw: u64,
    pub cost_lamports: u64,
    pub protocol_fee_lamports: u64,
    pub creator_fee_lamports: u64,
    pub total_spent_lamports: u64,
}

#[derive(Clone, Copy, Debug)]
pub struct SellQuote {
    pub tokens_in_whole: u64,
    pub tokens_in_raw: u64,
    pub refund_lamports: u64,
    pub protocol_fee_lamports: u64,
    pub creator_fee_lamports: u64,
    pub user_receives_lamports: u64,
}

/// Quote buy_exact_in: max whole-token amount such that total_spent <= lamports_in_max.
pub fn quote_buy_exact_in(
    decimals: u8,
    base_price_lamports: u64,
    slope_lamports: u64,
    sold_supply_raw: u64,
    total_supply_raw: u64,
    protocol_fee_bps: u16,
    creator_fee_bps: u16,
    lamports_in_max: u64,
) -> Result<BuyQuote, CurveError> {
    if lamports_in_max == 0 {
        return Err(CurveError::InvalidAmount);
    }

    let scale = pow10(decimals)?;
    if sold_supply_raw % scale != 0 || total_supply_raw % scale != 0 {
        return Err(CurveError::InvalidAmount);
    }
    if sold_supply_raw > total_supply_raw {
        return Err(CurveError::InvalidAmount);
    }

    let sold_whole = sold_supply_raw / scale;
    let remaining_whole = (total_supply_raw - sold_supply_raw) / scale;
    if remaining_whole == 0 {
        return Err(CurveError::SoldOut);
    }

    // Exponential search to find an upper bound.
    let mut lo: u64 = 0;
    let mut hi: u64 = 1;
    loop {
        if hi > remaining_whole {
            hi = remaining_whole + 1;
            break;
        }
        let cost = cost_to_buy_whole(base_price_lamports, slope_lamports, sold_whole, hi)?;
        let (pf, cf, _) = fee_breakdown(cost, protocol_fee_bps, creator_fee_bps)?;
        let total = cost
            .checked_add(pf)
            .and_then(|x| x.checked_add(cf))
            .ok_or(CurveError::MathOverflow)?;
        if total > lamports_in_max {
            break;
        }
        if hi == remaining_whole {
            hi = remaining_whole + 1;
            break;
        }
        hi = hi
            .checked_mul(2)
            .ok_or(CurveError::MathOverflow)?;
    }

    // Binary search on [lo, hi)
    while lo + 1 < hi {
        let mid = (lo + hi) / 2;
        let cost = cost_to_buy_whole(base_price_lamports, slope_lamports, sold_whole, mid)?;
        let (pf, cf, _) = fee_breakdown(cost, protocol_fee_bps, creator_fee_bps)?;
        let total = cost
            .checked_add(pf)
            .and_then(|x| x.checked_add(cf))
            .ok_or(CurveError::MathOverflow)?;
        if total <= lamports_in_max {
            lo = mid;
        } else {
            hi = mid;
        }
    }

    if lo == 0 {
        return Err(CurveError::InsufficientInput);
    }

    let tokens_out_raw = (lo as u128)
        .checked_mul(scale as u128)
        .ok_or(CurveError::MathOverflow)?;
    if tokens_out_raw > u64::MAX as u128 {
        return Err(CurveError::MathOverflow);
    }
    let tokens_out_raw = tokens_out_raw as u64;

    let cost = cost_to_buy_whole(base_price_lamports, slope_lamports, sold_whole, lo)?;
    let (pf, cf, _) = fee_breakdown(cost, protocol_fee_bps, creator_fee_bps)?;
    let total = cost
        .checked_add(pf)
        .and_then(|x| x.checked_add(cf))
        .ok_or(CurveError::MathOverflow)?;

    Ok(BuyQuote {
        tokens_out_whole: lo,
        tokens_out_raw,
        cost_lamports: cost,
        protocol_fee_lamports: pf,
        creator_fee_lamports: cf,
        total_spent_lamports: total,
    })
}

pub fn quote_sell_exact_in(
    decimals: u8,
    base_price_lamports: u64,
    slope_lamports: u64,
    sold_supply_raw: u64,
    protocol_fee_bps: u16,
    creator_fee_bps: u16,
    tokens_in_raw: u64,
) -> Result<SellQuote, CurveError> {
    if tokens_in_raw == 0 {
        return Err(CurveError::InvalidAmount);
    }

    let scale = pow10(decimals)?;
    if tokens_in_raw % scale != 0 || sold_supply_raw % scale != 0 {
        return Err(CurveError::InvalidAmount);
    }

    let sold_whole = sold_supply_raw / scale;
    let tokens_in_whole = tokens_in_raw / scale;
    if tokens_in_whole == 0 || tokens_in_whole > sold_whole {
        return Err(CurveError::InvalidAmount);
    }

    let refund = refund_for_sell_whole(base_price_lamports, slope_lamports, sold_whole, tokens_in_whole)?;
    let (pf, cf, _) = fee_breakdown(refund, protocol_fee_bps, creator_fee_bps)?;
    let fees = pf.checked_add(cf).ok_or(CurveError::MathOverflow)?;
    let user_receives = refund.checked_sub(fees).ok_or(CurveError::MathOverflow)?;

    Ok(SellQuote {
        tokens_in_whole,
        tokens_in_raw,
        refund_lamports: refund,
        protocol_fee_lamports: pf,
        creator_fee_lamports: cf,
        user_receives_lamports: user_receives,
    })
}


