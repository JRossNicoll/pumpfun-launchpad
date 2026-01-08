use solana_program::program_error::ProgramError;

/// Custom program errors (explicit codes for auditability).
///
/// NOTE: Keep these stable once deployed.
#[repr(u32)]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum CurveError {
    InvalidInstruction = 0x0,
    InvalidPda = 0x1,
    AlreadyInitialized = 0x2,
    NotAuthorized = 0x3,
    InvalidSystemProgram = 0x4,
    InvalidTokenProgram = 0x5,
    InvalidAccountOwner = 0x6,
    InvalidAccountData = 0x7,
    FeesTooHigh = 0x8,
    Paused = 0x9,
    NotStarted = 0xA,
    AntiSnipeLimit = 0xB,
    InvalidMint = 0xC,
    InvalidMintAuthority = 0xD,
    InvalidTokenAccount = 0xE,
    InvalidVaultOwner = 0xF,
    InvalidVaultAta = 0x10,
    InvalidUserAta = 0x11,
    InvalidFeeRecipient = 0x12,
    SoldOut = 0x13,
    InsufficientInput = 0x14,
    SlippageExceeded = 0x15,
    InsufficientVaultTokens = 0x16,
    InsufficientCollateral = 0x17,
    InvalidAmount = 0x18,
    MathOverflow = 0x19,
}

impl From<CurveError> for ProgramError {
    fn from(e: CurveError) -> Self {
        ProgramError::Custom(e as u32)
    }
}


