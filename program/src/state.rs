use solana_program::pubkey::Pubkey;

use crate::error::CurveError;

pub const GLOBAL_CONFIG_VERSION: u8 = 1;
pub const CURVE_STATE_VERSION: u8 = 1;

/// GlobalConfig fixed layout (matches docs + TS decoder).
///
/// Layout:
/// - u8  version
/// - u8  bump
/// - [32] admin
/// - [32] protocol_fee_recipient
/// - u16 protocol_fee_bps
/// - u16 creator_fee_bps
/// - u8  paused
/// - [64] reserved
pub const GLOBAL_CONFIG_LEN: usize = 1 + 1 + 32 + 32 + 2 + 2 + 1 + 64;

#[derive(Clone, Copy, Debug)]
pub struct GlobalConfig {
    pub version: u8,
    pub bump: u8,
    pub admin: Pubkey,
    pub protocol_fee_recipient: Pubkey,
    pub protocol_fee_bps: u16,
    pub creator_fee_bps: u16,
    pub paused: bool,
}

impl GlobalConfig {
    pub fn pack_into_slice(&self, dst: &mut [u8]) -> Result<(), CurveError> {
        if dst.len() < GLOBAL_CONFIG_LEN {
            return Err(CurveError::InvalidAccountData);
        }
        dst.fill(0);
        dst[0] = self.version;
        dst[1] = self.bump;
        dst[2..34].copy_from_slice(self.admin.as_ref());
        dst[34..66].copy_from_slice(self.protocol_fee_recipient.as_ref());
        dst[66..68].copy_from_slice(&self.protocol_fee_bps.to_le_bytes());
        dst[68..70].copy_from_slice(&self.creator_fee_bps.to_le_bytes());
        dst[70] = if self.paused { 1 } else { 0 };
        Ok(())
    }

    pub fn unpack_from_slice(src: &[u8]) -> Result<Self, CurveError> {
        if src.len() < GLOBAL_CONFIG_LEN {
            return Err(CurveError::InvalidAccountData);
        }
        let version = src[0];
        let bump = src[1];
        let admin = Pubkey::new_from_array(src[2..34].try_into().map_err(|_| CurveError::InvalidAccountData)?);
        let protocol_fee_recipient =
            Pubkey::new_from_array(src[34..66].try_into().map_err(|_| CurveError::InvalidAccountData)?);
        let protocol_fee_bps = u16::from_le_bytes(src[66..68].try_into().map_err(|_| CurveError::InvalidAccountData)?);
        let creator_fee_bps = u16::from_le_bytes(src[68..70].try_into().map_err(|_| CurveError::InvalidAccountData)?);
        let paused = src[70] != 0;
        Ok(GlobalConfig {
            version,
            bump,
            admin,
            protocol_fee_recipient,
            protocol_fee_bps,
            creator_fee_bps,
            paused,
        })
    }
}

/// CurveState fixed layout (matches docs + TS decoder).
///
/// Layout:
/// - u8  version
/// - u8  bump
/// - [32] config
/// - [32] mint
/// - [32] creator
/// - u8  decimals
/// - u64 total_supply_raw
/// - u64 sold_supply_raw
/// - u64 base_price_lamports
/// - u64 slope_lamports
/// - i64 start_ts
/// - i64 anti_snipe_end_ts
/// - u64 anti_snipe_max_buy_lamports
/// - [64] reserved
pub const CURVE_STATE_LEN: usize =
    1 + 1 + 32 + 32 + 32 + 1 + 8 + 8 + 8 + 8 + 8 + 8 + 8 + 64;

#[derive(Clone, Copy, Debug)]
pub struct CurveState {
    pub version: u8,
    pub bump: u8,
    pub config: Pubkey,
    pub mint: Pubkey,
    pub creator: Pubkey,
    pub decimals: u8,
    pub total_supply_raw: u64,
    pub sold_supply_raw: u64,
    pub base_price_lamports: u64,
    pub slope_lamports: u64,
    pub start_ts: i64,
    pub anti_snipe_end_ts: i64,
    pub anti_snipe_max_buy_lamports: u64,
}

impl CurveState {
    pub fn pack_into_slice(&self, dst: &mut [u8]) -> Result<(), CurveError> {
        if dst.len() < CURVE_STATE_LEN {
            return Err(CurveError::InvalidAccountData);
        }
        dst.fill(0);
        dst[0] = self.version;
        dst[1] = self.bump;
        dst[2..34].copy_from_slice(self.config.as_ref());
        dst[34..66].copy_from_slice(self.mint.as_ref());
        dst[66..98].copy_from_slice(self.creator.as_ref());
        dst[98] = self.decimals;
        dst[99..107].copy_from_slice(&self.total_supply_raw.to_le_bytes());
        dst[107..115].copy_from_slice(&self.sold_supply_raw.to_le_bytes());
        dst[115..123].copy_from_slice(&self.base_price_lamports.to_le_bytes());
        dst[123..131].copy_from_slice(&self.slope_lamports.to_le_bytes());
        dst[131..139].copy_from_slice(&self.start_ts.to_le_bytes());
        dst[139..147].copy_from_slice(&self.anti_snipe_end_ts.to_le_bytes());
        dst[147..155].copy_from_slice(&self.anti_snipe_max_buy_lamports.to_le_bytes());
        Ok(())
    }

    pub fn unpack_from_slice(src: &[u8]) -> Result<Self, CurveError> {
        if src.len() < CURVE_STATE_LEN {
            return Err(CurveError::InvalidAccountData);
        }
        let version = src[0];
        let bump = src[1];
        let config = Pubkey::new_from_array(src[2..34].try_into().map_err(|_| CurveError::InvalidAccountData)?);
        let mint = Pubkey::new_from_array(src[34..66].try_into().map_err(|_| CurveError::InvalidAccountData)?);
        let creator = Pubkey::new_from_array(src[66..98].try_into().map_err(|_| CurveError::InvalidAccountData)?);
        let decimals = src[98];
        let total_supply_raw =
            u64::from_le_bytes(src[99..107].try_into().map_err(|_| CurveError::InvalidAccountData)?);
        let sold_supply_raw =
            u64::from_le_bytes(src[107..115].try_into().map_err(|_| CurveError::InvalidAccountData)?);
        let base_price_lamports =
            u64::from_le_bytes(src[115..123].try_into().map_err(|_| CurveError::InvalidAccountData)?);
        let slope_lamports =
            u64::from_le_bytes(src[123..131].try_into().map_err(|_| CurveError::InvalidAccountData)?);
        let start_ts = i64::from_le_bytes(src[131..139].try_into().map_err(|_| CurveError::InvalidAccountData)?);
        let anti_snipe_end_ts =
            i64::from_le_bytes(src[139..147].try_into().map_err(|_| CurveError::InvalidAccountData)?);
        let anti_snipe_max_buy_lamports =
            u64::from_le_bytes(src[147..155].try_into().map_err(|_| CurveError::InvalidAccountData)?);

        Ok(CurveState {
            version,
            bump,
            config,
            mint,
            creator,
            decimals,
            total_supply_raw,
            sold_supply_raw,
            base_price_lamports,
            slope_lamports,
            start_ts,
            anti_snipe_end_ts,
            anti_snipe_max_buy_lamports,
        })
    }
}


