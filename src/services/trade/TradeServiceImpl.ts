import type { TradeIntent, TradeService, TradeValidationResult } from "@/services/trade/TradeService";
import { isValidPubkey, parseU64String } from "@/services/validation";

export class TradeServiceImpl implements TradeService {
  async validateIntent(intent: TradeIntent): Promise<TradeValidationResult> {
    if (!intent || typeof intent !== "object")
      return { ok: false, error: "Invalid payload." };

    if (!intent.mint || typeof intent.mint !== "string" || !isValidPubkey(intent.mint))
      return { ok: false, error: "Invalid mint." };

    if (intent.side !== "buy" && intent.side !== "sell")
      return { ok: false, error: "side must be buy|sell." };

    const amountIn = parseU64String(intent.amountIn);
    const minOut = parseU64String(intent.minOut);
    if (amountIn == null || amountIn <= 0n)
      return { ok: false, error: "amountIn must be a u64 string > 0." };
    if (minOut == null)
      return { ok: false, error: "minOut must be a u64 string." };

    const slippageBps = intent.slippageBps ?? 0;
    if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 10_000)
      return { ok: false, error: "slippageBps must be 0..10000." };

    if (intent.user && !isValidPubkey(intent.user))
      return { ok: false, error: "Invalid user public key." };

    return {
      ok: true,
      normalized: {
        ...intent,
        mint: intent.mint,
        side: intent.side,
        amountIn: amountIn.toString(),
        minOut: minOut.toString(),
      },
    };
  }

  async record(_intent: TradeIntent): Promise<void> {
    // Placeholder: store to DB / publish to queue / indexer.
    return;
  }
}


