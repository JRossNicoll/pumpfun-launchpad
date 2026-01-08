export type TradeSide = "buy" | "sell";

export type TradeIntent = {
  mint: string;
  side: TradeSide;
  amountIn: string; // lamports (buy) or raw token units (sell) as string
  minOut: string; // lamports/token units as string
  slippageBps?: number;
  user?: string; // base58 pubkey (optional in placeholder)
  createdAt?: string;
};

export type TradeValidationResult =
  | { ok: true; normalized: Required<Pick<TradeIntent, "mint" | "side" | "amountIn" | "minOut">> & TradeIntent }
  | { ok: false; error: string };

export interface TradeService {
  /**
   * Validate off-chain intent shape and safety constraints (amounts, slippage, timestamps).
   * Does NOT execute on-chain trades by itself.
   */
  validateIntent(intent: TradeIntent): Promise<TradeValidationResult>;

  /**
   * Placeholder: record trade to storage / queue an indexer job.
   */
  record(intent: TradeIntent): Promise<void>;
}


