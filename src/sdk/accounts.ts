import { PublicKey } from "@solana/web3.js";

export type GlobalConfigAccount = {
  version: number;
  admin: PublicKey;
  protocolFeeRecipient: PublicKey;
  protocolFeeBps: number;
  creatorFeeBps: number;
  paused: boolean;
};

export type CurveStateAccount = {
  version: number;
  config: PublicKey;
  mint: PublicKey;
  creator: PublicKey;
  bump: number;
  decimals: number;
  totalSupplyRaw: bigint;
  soldSupplyRaw: bigint;
  basePriceLamports: bigint;
  slopeLamports: bigint;
  startTs: bigint; // i64 unix seconds
  antiSnipeEndTs: bigint; // i64 unix seconds
  antiSnipeMaxBuyLamports: bigint;
};

function readU8(buf: Buffer, offset: number): number {
  return buf.readUInt8(offset);
}

function readU16LE(buf: Buffer, offset: number): number {
  return buf.readUInt16LE(offset);
}

function readU64LE(buf: Buffer, offset: number): bigint {
  return buf.readBigUInt64LE(offset);
}

function readI64LE(buf: Buffer, offset: number): bigint {
  return buf.readBigInt64LE(offset);
}

function readPubkey(buf: Buffer, offset: number): PublicKey {
  return new PublicKey(buf.subarray(offset, offset + 32));
}

/**
 * GlobalConfig layout (proposed, fixed-size):
 * - u8  version
 * - u8  bump
 * - [32] admin
 * - [32] protocol_fee_recipient
 * - u16 protocol_fee_bps
 * - u16 creator_fee_bps
 * - u8  paused
 * - [64] reserved
 */
export function decodeGlobalConfig(data: Buffer): GlobalConfigAccount {
  if (data.length < 1 + 1 + 32 + 32 + 2 + 2 + 1) {
    throw new Error("GlobalConfig: data too short");
  }
  const version = readU8(data, 0);
  // bump at 1 (unused by client currently)
  const admin = readPubkey(data, 2);
  const protocolFeeRecipient = readPubkey(data, 34);
  const protocolFeeBps = readU16LE(data, 66);
  const creatorFeeBps = readU16LE(data, 68);
  const paused = readU8(data, 70) !== 0;

  return {
    version,
    admin,
    protocolFeeRecipient,
    protocolFeeBps,
    creatorFeeBps,
    paused,
  };
}

/**
 * CurveState layout (proposed, fixed-size):
 * - u8  version
 * - u8  bump
 * - [32] config
 * - [32] mint
 * - [32] creator
 * - u8  decimals
 * - u64 total_supply_raw
 * - u64 sold_supply_raw
 * - u64 base_price_lamports
 * - u64 slope_lamports
 * - i64 start_ts
 * - i64 anti_snipe_end_ts
 * - u64 anti_snipe_max_buy_lamports
 * - [64] reserved
 */
export function decodeCurveState(data: Buffer): CurveStateAccount {
  const minLen =
    1 + 1 + 32 + 32 + 32 + 1 + 8 + 8 + 8 + 8 + 8 + 8 + 8;
  if (data.length < minLen) throw new Error("CurveState: data too short");

  const version = readU8(data, 0);
  const bump = readU8(data, 1);
  const config = readPubkey(data, 2);
  const mint = readPubkey(data, 34);
  const creator = readPubkey(data, 66);
  const decimals = readU8(data, 98);
  const totalSupplyRaw = readU64LE(data, 99);
  const soldSupplyRaw = readU64LE(data, 107);
  const basePriceLamports = readU64LE(data, 115);
  const slopeLamports = readU64LE(data, 123);
  const startTs = readI64LE(data, 131);
  const antiSnipeEndTs = readI64LE(data, 139);
  const antiSnipeMaxBuyLamports = readU64LE(data, 147);

  return {
    version,
    config,
    mint,
    creator,
    bump,
    decimals,
    totalSupplyRaw,
    soldSupplyRaw,
    basePriceLamports,
    slopeLamports,
    startTs,
    antiSnipeEndTs,
    antiSnipeMaxBuyLamports,
  };
}


