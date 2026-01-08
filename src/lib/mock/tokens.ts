import type { TokenSummary } from "@/lib/types";

export const mockTokens: TokenSummary[] = [
  {
    mint: "So11111111111111111111111111111111111111112",
    name: "Solana",
    symbol: "SOL",
    description: "Mock token for UI scaffolding.",
    marketCapUsd: 999_000_000_000,
    volume24hUsd: 1_200_000_000,
    change24hPct: 3.42,
  },
  {
    mint: "11111111111111111111111111111111",
    name: "Bonding Curve Token",
    symbol: "BOND",
    description: "Example fair-launch curve token.",
    marketCapUsd: 2_450_000,
    volume24hUsd: 312_000,
    change24hPct: -8.1,
  },
  {
    mint: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    name: "Launchpad Demo",
    symbol: "LPD",
    description: "Replace this feed with your backend indexer.",
    marketCapUsd: 850_000,
    volume24hUsd: 95_100,
    change24hPct: 12.8,
  },
];


