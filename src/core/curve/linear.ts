export type LinearCurveParams = {
  /**
   * Price at supply=0 for 1 whole token (in lamports).
   */
  basePriceLamports: bigint;
  /**
   * Price increase per 1 whole token of supply (in lamports).
   */
  slopeLamports: bigint;
  /**
   * Protocol fee taken on each trade (in basis points).
   */
  protocolFeeBps: number;
  /**
   * Creator fee taken on each trade (in basis points).
   */
  creatorFeeBps: number;
  /**
   * SPL token decimals (used to convert raw units ↔ whole tokens).
   */
  decimals: number;
};

export type LinearCurveState = {
  /**
   * Current circulating supply in raw units (10^decimals).
   */
  supplyRaw: bigint;
};

export type BuyQuote = {
  tokensOutRaw: bigint;
  costLamports: bigint;
  protocolFeeLamports: bigint;
  creatorFeeLamports: bigint;
  totalFeeLamports: bigint;
  totalLamports: bigint;
};

export type SellQuote = {
  tokensInRaw: bigint;
  refundLamports: bigint;
  protocolFeeLamports: bigint;
  creatorFeeLamports: bigint;
  totalFeeLamports: bigint;
  userReceivesLamports: bigint;
};

export function pow10(decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error("decimals must be 0..18");
  }
  let x = 1n;
  for (let i = 0; i < decimals; i++) x *= 10n;
  return x;
}

function assertU16Bps(bps: number, name: string) {
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) {
    throw new Error(`${name} must be 0..10000`);
  }
}

function assertFeeBps(params: Pick<LinearCurveParams, "protocolFeeBps" | "creatorFeeBps">) {
  assertU16Bps(params.protocolFeeBps, "protocolFeeBps");
  assertU16Bps(params.creatorFeeBps, "creatorFeeBps");
  if (params.protocolFeeBps + params.creatorFeeBps > 10_000) {
    throw new Error("protocolFeeBps + creatorFeeBps must be <= 10000");
  }
}

function feeBreakdown(
  amountLamports: bigint,
  params: Pick<LinearCurveParams, "protocolFeeBps" | "creatorFeeBps">,
): {
  protocolFeeLamports: bigint;
  creatorFeeLamports: bigint;
  totalFeeLamports: bigint;
} {
  const protocolFeeLamports =
    (amountLamports * BigInt(params.protocolFeeBps)) / 10_000n;
  const creatorFeeLamports =
    (amountLamports * BigInt(params.creatorFeeBps)) / 10_000n;
  return {
    protocolFeeLamports,
    creatorFeeLamports,
    totalFeeLamports: protocolFeeLamports + creatorFeeLamports,
  };
}

export function supplyWhole(params: LinearCurveParams, state: LinearCurveState): bigint {
  const scale = pow10(params.decimals);
  return state.supplyRaw / scale;
}

export function costToBuyWholeTokens(
  params: LinearCurveParams,
  state: LinearCurveState,
  tokensOutWhole: bigint,
): {
  costLamports: bigint;
  protocolFeeLamports: bigint;
  creatorFeeLamports: bigint;
  totalFeeLamports: bigint;
  totalLamports: bigint;
} {
  assertFeeBps(params);
  if (tokensOutWhole <= 0n) throw new Error("tokensOutWhole must be > 0");

  const s = supplyWhole(params, state);
  const d = tokensOutWhole;

  // Integral of p(x) = base + slope*x from s..s+d
  // cost = base*d + slope*((s+d)^2 - s^2)/2
  const baseCost = params.basePriceLamports * d;
  const slopePart = params.slopeLamports * (((s + d) * (s + d) - s * s) / 2n);
  const costLamports = baseCost + slopePart;
  const { protocolFeeLamports, creatorFeeLamports, totalFeeLamports } =
    feeBreakdown(costLamports, params);
  return {
    costLamports,
    protocolFeeLamports,
    creatorFeeLamports,
    totalFeeLamports,
    totalLamports: costLamports + totalFeeLamports,
  };
}

export function refundForSellWholeTokens(
  params: LinearCurveParams,
  state: LinearCurveState,
  tokensInWhole: bigint,
): {
  refundLamports: bigint;
  protocolFeeLamports: bigint;
  creatorFeeLamports: bigint;
  totalFeeLamports: bigint;
  userReceivesLamports: bigint;
} {
  assertFeeBps(params);
  if (tokensInWhole <= 0n) throw new Error("tokensInWhole must be > 0");

  const s = supplyWhole(params, state);
  const d = tokensInWhole;
  if (d > s) throw new Error("cannot sell more than current supply");

  // Refund is integral from (s-d)..s
  const baseRefund = params.basePriceLamports * d;
  const slopePart = params.slopeLamports * ((s * s - (s - d) * (s - d)) / 2n);
  const refundLamports = baseRefund + slopePart;
  const { protocolFeeLamports, creatorFeeLamports, totalFeeLamports } =
    feeBreakdown(refundLamports, params);
  const userReceivesLamports = refundLamports - totalFeeLamports;
  return {
    refundLamports,
    protocolFeeLamports,
    creatorFeeLamports,
    totalFeeLamports,
    userReceivesLamports,
  };
}

export function quoteBuyExactIn(
  params: LinearCurveParams,
  state: LinearCurveState,
  lamportsIn: bigint,
): BuyQuote {
  if (lamportsIn <= 0n) throw new Error("lamportsIn must be > 0");

  // Find maximum whole-token amount d such that total <= lamportsIn
  let lo = 0n;
  let hi = 1n;
  while (true) {
    const { totalLamports } = costToBuyWholeTokens(params, state, hi);
    if (totalLamports > lamportsIn) break;
    hi *= 2n;
    if (hi > 10_000_000n) break; // safety cap for UI quoting
  }

  while (lo + 1n < hi) {
    const mid = (lo + hi) / 2n;
    const { totalLamports } = costToBuyWholeTokens(params, state, mid);
    if (totalLamports <= lamportsIn) lo = mid;
    else hi = mid;
  }

  if (lo === 0n) {
    return {
      tokensOutRaw: 0n,
      costLamports: 0n,
      protocolFeeLamports: 0n,
      creatorFeeLamports: 0n,
      totalFeeLamports: 0n,
      totalLamports: 0n,
    };
  }

  const {
    costLamports,
    protocolFeeLamports,
    creatorFeeLamports,
    totalFeeLamports,
    totalLamports,
  } = costToBuyWholeTokens(params, state, lo);
  const scale = pow10(params.decimals);
  return {
    tokensOutRaw: lo * scale,
    costLamports,
    protocolFeeLamports,
    creatorFeeLamports,
    totalFeeLamports,
    totalLamports,
  };
}

export function quoteSellExactIn(
  params: LinearCurveParams,
  state: LinearCurveState,
  tokensInRaw: bigint,
): SellQuote {
  if (tokensInRaw <= 0n) throw new Error("tokensInRaw must be > 0");
  const scale = pow10(params.decimals);
  const tokensInWhole = tokensInRaw / scale;
  if (tokensInWhole <= 0n) {
    return {
      tokensInRaw: 0n,
      refundLamports: 0n,
      protocolFeeLamports: 0n,
      creatorFeeLamports: 0n,
      totalFeeLamports: 0n,
      userReceivesLamports: 0n,
    };
  }
  const {
    refundLamports,
    protocolFeeLamports,
    creatorFeeLamports,
    totalFeeLamports,
    userReceivesLamports,
  } = refundForSellWholeTokens(
    params,
    state,
    tokensInWhole,
  );
  return {
    tokensInRaw: tokensInWhole * scale,
    refundLamports,
    protocolFeeLamports,
    creatorFeeLamports,
    totalFeeLamports,
    userReceivesLamports,
  };
}


