import { PublicKey } from "@solana/web3.js";

import type { CreateTokenInput } from "@/lib/types";

export function isValidPubkey(s: string): boolean {
  try {
    // eslint-disable-next-line no-new
    new PublicKey(s);
    return true;
  } catch {
    return false;
  }
}

export function normalizeOptionalUrl(input?: string): string | undefined {
  const v = input?.trim();
  if (!v) return undefined;
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}

export function validateCreateTokenInput(input: CreateTokenInput): {
  ok: true;
  normalized: CreateTokenInput;
} | { ok: false; error: string } {
  const name = input.name?.trim();
  const symbol = input.symbol?.trim();
  const description = input.description?.trim();

  if (!name || name.length < 2 || name.length > 32)
    return { ok: false, error: "Name must be 2–32 chars." };
  if (!symbol || symbol.length < 1 || symbol.length > 10)
    return { ok: false, error: "Symbol must be 1–10 chars." };
  if (!description || description.length < 2 || description.length > 280)
    return { ok: false, error: "Description must be 2–280 chars." };

  if (input.creator && !isValidPubkey(input.creator))
    return { ok: false, error: "Invalid creator public key." };

  const normalized: CreateTokenInput = {
    name,
    symbol: symbol.toUpperCase(),
    description,
    imageUrl: normalizeOptionalUrl(input.imageUrl),
    website: normalizeOptionalUrl(input.website),
    twitter: input.twitter?.trim() || undefined,
    telegram: input.telegram?.trim() || undefined,
    creator: input.creator,
  };

  return { ok: true, normalized };
}

export function parseU64String(s: string): bigint | null {
  if (typeof s !== "string") return null;
  if (!/^\d+$/.test(s)) return null;
  try {
    const n = BigInt(s);
    if (n < 0n) return null;
    if (n > 18446744073709551615n) return null;
    return n;
  } catch {
    return null;
  }
}


