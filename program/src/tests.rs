use solana_program::pubkey::Pubkey;

use crate::{
    error::CurveError,
    instruction::{
        parse_any, BuyExactInIx, CurveInstruction, InitializeConfigIx, InitializeCurveIx,
        SellExactInIx, UpdateConfigIx, TAG_BUY_EXACT_IN, TAG_CLOSE_CURVE, TAG_INITIALIZE_CONFIG,
        TAG_INITIALIZE_CURVE, TAG_SELL_EXACT_IN, TAG_UPDATE_CONFIG,
    },
    logic::{check_buy_slippage, check_buy_time_gates, check_fee_bps_sum, check_sell_slippage},
    math::{cost_to_buy_whole, quote_buy_exact_in, quote_sell_exact_in, refund_for_sell_whole},
    state::{CurveState, GlobalConfig, CURVE_STATE_LEN, GLOBAL_CONFIG_LEN},
};

#[test]
fn instruction_decoding_routing() {
    let protocol_fee_recipient = Pubkey::new_unique();
    let data = {
        let mut v = Vec::new();
        v.push(TAG_INITIALIZE_CONFIG);
        v.extend_from_slice(&100u16.to_le_bytes());
        v.extend_from_slice(&200u16.to_le_bytes());
        v.extend_from_slice(protocol_fee_recipient.as_ref());
        v.push(1u8);
        v
    };

    match parse_any(&data).unwrap() {
        CurveInstruction::InitializeConfig(ix) => {
            assert_eq!(ix.protocol_fee_bps, 100);
            assert_eq!(ix.creator_fee_bps, 200);
            assert_eq!(ix.protocol_fee_recipient, protocol_fee_recipient);
            assert!(ix.paused);
        }
        _ => panic!("wrong instruction variant"),
    }

    // Ensure tags map to the expected variants.
    let mk_u64_pair = |tag: u8| -> Vec<u8> {
        let mut v = vec![tag];
        v.extend_from_slice(&123u64.to_le_bytes());
        v.extend_from_slice(&456u64.to_le_bytes());
        v
    };
    assert!(matches!(
        parse_any(&mk_u64_pair(TAG_BUY_EXACT_IN)).unwrap(),
        CurveInstruction::BuyExactIn(BuyExactInIx { .. })
    ));
    assert!(matches!(
        parse_any(&mk_u64_pair(TAG_SELL_EXACT_IN)).unwrap(),
        CurveInstruction::SellExactIn(SellExactInIx { .. })
    ));

    let mk_init_curve = || -> Vec<u8> {
        let mut v = vec![TAG_INITIALIZE_CURVE];
        v.push(6u8);
        v.extend_from_slice(&1_000_000u64.to_le_bytes());
        v.extend_from_slice(&5_000u64.to_le_bytes());
        v.extend_from_slice(&10u64.to_le_bytes());
        v.extend_from_slice(&0i64.to_le_bytes());
        v.extend_from_slice(&0i64.to_le_bytes());
        v.extend_from_slice(&0u64.to_le_bytes());
        v
    };
    assert!(matches!(
        parse_any(&mk_init_curve()).unwrap(),
        CurveInstruction::InitializeCurve(InitializeCurveIx { decimals: 6, .. })
    ));

    assert!(matches!(
        parse_any(&[TAG_UPDATE_CONFIG, 0, 0, 0, 0, 0, 0, 0]).err().unwrap(),
        CurveError::InvalidInstruction
    ));

    assert!(matches!(
        parse_any(&[TAG_CLOSE_CURVE]).unwrap(),
        CurveInstruction::CloseCurve(_)
    ));
}

#[test]
fn state_pack_unpack_roundtrip() {
    let admin = Pubkey::new_unique();
    let protocol_fee_recipient = Pubkey::new_unique();

    let cfg = GlobalConfig {
        version: 1,
        bump: 254,
        admin,
        protocol_fee_recipient,
        protocol_fee_bps: 50,
        creator_fee_bps: 50,
        paused: true,
    };
    let mut buf = vec![0u8; GLOBAL_CONFIG_LEN];
    cfg.pack_into_slice(&mut buf).unwrap();
    let decoded = GlobalConfig::unpack_from_slice(&buf).unwrap();
    assert_eq!(decoded.version, cfg.version);
    assert_eq!(decoded.bump, cfg.bump);
    assert_eq!(decoded.admin, cfg.admin);
    assert_eq!(decoded.protocol_fee_recipient, cfg.protocol_fee_recipient);
    assert_eq!(decoded.protocol_fee_bps, cfg.protocol_fee_bps);
    assert_eq!(decoded.creator_fee_bps, cfg.creator_fee_bps);
    assert_eq!(decoded.paused, cfg.paused);

    let mint = Pubkey::new_unique();
    let creator = Pubkey::new_unique();
    let curve = CurveState {
        version: 1,
        bump: 1,
        config: Pubkey::new_unique(),
        mint,
        creator,
        decimals: 6,
        total_supply_raw: 1_000_000_000_000u64,
        sold_supply_raw: 123_000_000u64,
        base_price_lamports: 5_000,
        slope_lamports: 10,
        start_ts: 100,
        anti_snipe_end_ts: 200,
        anti_snipe_max_buy_lamports: 300_000_000,
    };
    let mut buf2 = vec![0u8; CURVE_STATE_LEN];
    curve.pack_into_slice(&mut buf2).unwrap();
    let decoded2 = CurveState::unpack_from_slice(&buf2).unwrap();
    assert_eq!(decoded2.version, curve.version);
    assert_eq!(decoded2.bump, curve.bump);
    assert_eq!(decoded2.config, curve.config);
    assert_eq!(decoded2.mint, curve.mint);
    assert_eq!(decoded2.creator, curve.creator);
    assert_eq!(decoded2.decimals, curve.decimals);
    assert_eq!(decoded2.total_supply_raw, curve.total_supply_raw);
    assert_eq!(decoded2.sold_supply_raw, curve.sold_supply_raw);
    assert_eq!(decoded2.base_price_lamports, curve.base_price_lamports);
    assert_eq!(decoded2.slope_lamports, curve.slope_lamports);
    assert_eq!(decoded2.start_ts, curve.start_ts);
    assert_eq!(decoded2.anti_snipe_end_ts, curve.anti_snipe_end_ts);
    assert_eq!(
        decoded2.anti_snipe_max_buy_lamports,
        curve.anti_snipe_max_buy_lamports
    );
}

#[test]
fn curve_math_symmetry_and_rounding() {
    // Symmetry: buy cost from s..s+d == sell refund at (s+d) for d.
    let base = 5_000u64;
    let slope = 10u64;
    let s = 123u64;
    let d = 77u64;
    let cost = cost_to_buy_whole(base, slope, s, d).unwrap();
    let refund = refund_for_sell_whole(base, slope, s + d, d).unwrap();
    assert_eq!(cost, refund);

    // Rounding correctness: we intentionally do (diff/2) before multiplying by slope.
    // With s=0,d=1 => diff=1 => diff/2=0 => slope_part=0 even if slope is odd.
    let cost_round = cost_to_buy_whole(0, 3, 0, 1).unwrap();
    assert_eq!(cost_round, 0);
}

#[test]
fn invariant_fee_sum() {
    assert!(check_fee_bps_sum(10_000, 0).is_ok());
    assert!(check_fee_bps_sum(9_999, 1).is_ok());
    assert!(matches!(
        check_fee_bps_sum(9_000, 2_000).err().unwrap(),
        CurveError::FeesTooHigh
    ));
}

#[test]
fn invariant_sold_supply_le_total_supply_in_quote_buy() {
    // sold_supply_raw > total_supply_raw should fail deterministically.
    let res = quote_buy_exact_in(
        6,
        5_000,
        10,
        2_000_000_000u64,
        1_000_000_000u64,
        50,
        50,
        1_000_000_000u64,
    );
    assert!(matches!(res.err().unwrap(), CurveError::InvalidAmount));
}

#[test]
fn slippage_rejection_paths() {
    assert!(check_buy_slippage(100, 100).is_ok());
    assert!(matches!(
        check_buy_slippage(99, 100).err().unwrap(),
        CurveError::SlippageExceeded
    ));

    assert!(check_sell_slippage(100, 100).is_ok());
    assert!(matches!(
        check_sell_slippage(99, 100).err().unwrap(),
        CurveError::SlippageExceeded
    ));
}

#[test]
fn anti_snipe_window_enforcement() {
    // Not started yet.
    assert!(matches!(
        check_buy_time_gates(99, 100, 0, 0, 1).err().unwrap(),
        CurveError::NotStarted
    ));

    // Within anti-snipe window: cap active.
    assert!(matches!(
        check_buy_time_gates(150, 100, 200, 10, 11).err().unwrap(),
        CurveError::AntiSnipeLimit
    ));

    // Cap disabled => ok.
    assert!(check_buy_time_gates(150, 100, 200, 0, 1_000_000).is_ok());

    // Window disabled => ok.
    assert!(check_buy_time_gates(150, 100, 0, 10, 1_000_000).is_ok());

    // After window => ok even if above cap.
    assert!(check_buy_time_gates(250, 100, 200, 10, 1_000_000).is_ok());
}

#[test]
fn quote_sell_exact_in_matches_refund_symmetry() {
    // Simple sanity: selling d at supply s should match refund_for_sell_whole.
    let decimals = 6u8;
    let scale = 1_000_000u64;
    let base = 5_000u64;
    let slope = 10u64;
    let sold_supply_raw = 200u64 * scale;
    let tokens_in_raw = 50u64 * scale;

    let quote = quote_sell_exact_in(decimals, base, slope, sold_supply_raw, 50, 50, tokens_in_raw).unwrap();
    let sold_whole = sold_supply_raw / scale;
    let d_whole = tokens_in_raw / scale;
    let refund = refund_for_sell_whole(base, slope, sold_whole, d_whole).unwrap();
    assert_eq!(quote.refund_lamports, refund);
}


