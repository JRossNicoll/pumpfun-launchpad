export type TokenSummary = {
  mint: string;
  name: string;
  symbol: string;
  description: string;
  imageUrl?: string;
  website?: string;
  twitter?: string;
  telegram?: string;
  creator?: string;
  createdAt?: string;
  marketCapUsd: number;
  volume24hUsd: number;
  change24hPct: number;
};

export type CreateTokenInput = {
  name: string;
  symbol: string;
  description: string;
  imageUrl?: string;
  website?: string;
  twitter?: string;
  telegram?: string;
  creator?: string;
};


