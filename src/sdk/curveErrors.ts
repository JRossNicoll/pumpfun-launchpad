import type { PublicKey } from "@solana/web3.js";

/**
 * SDK v1 — CurveError mapping (single source of truth)
 *
 * Keep this in sync with `program/src/error.rs` (CurveError).
 * These numeric codes are emitted as `ProgramError::Custom(code)`.
 */
export const CURVE_ERROR = {
  InvalidInstruction: 0x0,
  InvalidPda: 0x1,
  AlreadyInitialized: 0x2,
  NotAuthorized: 0x3,
  InvalidSystemProgram: 0x4,
  InvalidTokenProgram: 0x5,
  InvalidAccountOwner: 0x6,
  InvalidAccountData: 0x7,
  FeesTooHigh: 0x8,
  Paused: 0x9,
  NotStarted: 0x0a,
  AntiSnipeLimit: 0x0b,
  InvalidMint: 0x0c,
  InvalidMintAuthority: 0x0d,
  InvalidTokenAccount: 0x0e,
  InvalidVaultOwner: 0x0f,
  InvalidVaultAta: 0x10,
  InvalidUserAta: 0x11,
  InvalidFeeRecipient: 0x12,
  SoldOut: 0x13,
  InsufficientInput: 0x14,
  SlippageExceeded: 0x15,
  InsufficientVaultTokens: 0x16,
  InsufficientCollateral: 0x17,
  InvalidAmount: 0x18,
  MathOverflow: 0x19,
} as const;

export type CurveErrorName = keyof typeof CURVE_ERROR;
export type CurveErrorCode = (typeof CURVE_ERROR)[CurveErrorName];

const CODE_TO_NAME: Record<number, CurveErrorName> = Object.fromEntries(
  Object.entries(CURVE_ERROR).map(([name, code]) => [code, name as CurveErrorName]),
) as Record<number, CurveErrorName>;

export function curveErrorNameFromCode(code: number): CurveErrorName | null {
  return CODE_TO_NAME[code] ?? null;
}

export class CurveProgramError extends Error {
  /** Program id that emitted the error (if known). */
  readonly programId?: string;
  /** Custom error code (u32) from `ProgramError::Custom`. */
  readonly code: number;
  /** Canonical CurveError name (if known). */
  readonly curveError: CurveErrorName | "UnknownCustomError";
  /** Transaction signature (if known). */
  readonly signature?: string;
  /** On-chain logs (if available). */
  readonly logs?: string[];

  constructor(args: {
    message: string;
    code: number;
    curveError: CurveErrorName | "UnknownCustomError";
    programId?: PublicKey | string;
    signature?: string;
    logs?: string[];
  }) {
    super(args.message);
    this.name = "CurveProgramError";
    this.code = args.code;
    this.curveError = args.curveError;
    this.programId =
      typeof args.programId === "string" ? args.programId : args.programId?.toBase58();
    this.signature = args.signature;
    this.logs = args.logs;
  }
}

// Friendly subclasses for common errors (stable exports for v1).
export class SlippageExceededError extends CurveProgramError {}
export class AntiSnipeActiveError extends CurveProgramError {}
export class InsufficientCollateralError extends CurveProgramError {}
export class InvalidPdaError extends CurveProgramError {}
export class PausedError extends CurveProgramError {}

function instantiate(
  code: number,
  name: CurveErrorName | "UnknownCustomError",
  base: Omit<
    ConstructorParameters<typeof CurveProgramError>[0],
    "code" | "curveError" | "message"
  >,
) {
  const msg = `${name} (0x${code.toString(16)})`;
  const init = { ...base, message: msg, code, curveError: name as any };
  switch (name) {
    case "SlippageExceeded":
      return new SlippageExceededError(init);
    case "AntiSnipeLimit":
      // Expose a nicer name while keeping canonical mapping in `curveError`.
      return new AntiSnipeActiveError({ ...init, curveError: "AntiSnipeLimit" as any });
    case "InsufficientCollateral":
      return new InsufficientCollateralError(init);
    case "InvalidPda":
      return new InvalidPdaError(init);
    case "Paused":
      return new PausedError(init);
    default:
      return new CurveProgramError(init);
  }
}

/**
 * Extract a `ProgramError::Custom(code)` from logs for a specific program id.
 */
export function extractCustomErrorCodeFromLogs(logs: string[] | undefined, programId?: PublicKey): number | null {
  if (!logs || !logs.length) return null;

  const pid = programId?.toBase58();
  const re = /custom program error: 0x([0-9a-fA-F]+)/;

  for (const line of logs) {
    if (pid && !line.includes(pid)) continue;
    const m = line.match(re);
    if (!m) continue;
    return parseInt(m[1], 16);
  }

  // Fallback: any custom program error
  for (const line of logs) {
    const m = line.match(re);
    if (!m) continue;
    return parseInt(m[1], 16);
  }

  return null;
}

/**
 * Decode a Curve program error from logs (preferred) or from a raw custom code.
 */
export function decodeCurveProgramError(args: {
  programId?: PublicKey;
  signature?: string;
  logs?: string[];
  customCode?: number;
}): CurveProgramError | null {
  const code =
    args.customCode ?? extractCustomErrorCodeFromLogs(args.logs, args.programId);
  if (code == null) return null;
  const name = curveErrorNameFromCode(code) ?? "UnknownCustomError";
  return instantiate(code, name, {
    programId: args.programId,
    signature: args.signature,
    logs: args.logs,
  });
}


