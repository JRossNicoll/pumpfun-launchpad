export const LAMPORTS_PER_SOL = 1_000_000_000n;

export function parseSolToLamports(input: string): bigint | null {
  const s = input.trim();
  if (!s) return null;
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  if (frac.length > 9) return null;
  const fracPadded = (frac + "0".repeat(9)).slice(0, 9);
  try {
    return BigInt(whole) * LAMPORTS_PER_SOL + BigInt(fracPadded);
  } catch {
    return null;
  }
}

export function formatLamportsToSol(lamports: bigint): string {
  const sign = lamports < 0n ? "-" : "";
  const v = lamports < 0n ? -lamports : lamports;
  const whole = v / LAMPORTS_PER_SOL;
  const frac = v % LAMPORTS_PER_SOL;
  const fracStr = frac.toString().padStart(9, "0").replace(/0+$/, "");
  return fracStr ? `${sign}${whole.toString()}.${fracStr}` : `${sign}${whole.toString()}`;
}

export function parseDecimalToRawUnits(input: string, decimals: number): bigint | null {
  const s = input.trim();
  if (!s) return null;
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  if (frac.length > decimals) return null;
  const fracPadded = (frac + "0".repeat(decimals)).slice(0, decimals);
  try {
    const scale = BigInt("1" + "0".repeat(decimals));
    return BigInt(whole) * scale + BigInt(fracPadded || "0");
  } catch {
    return null;
  }
}

export function formatRawUnitsToDecimal(raw: bigint, decimals: number): string {
  const sign = raw < 0n ? "-" : "";
  const v = raw < 0n ? -raw : raw;
  const scale = BigInt("1" + "0".repeat(decimals));
  const whole = v / scale;
  const frac = v % scale;
  const fracStr = frac.toString().padStart(decimals, "0").replace(/0+$/, "");
  return fracStr ? `${sign}${whole.toString()}.${fracStr}` : `${sign}${whole.toString()}`;
}


