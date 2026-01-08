import type { TokenRecord, TokenService } from "@/services/token/TokenService";
import { validateCreateTokenInput } from "@/services/validation";

export class TokenServiceImpl implements TokenService {
  async announceToken(input: {
    mint: string;
    createdAt?: string;
    name: string;
    symbol: string;
    description: string;
    imageUrl?: string;
    website?: string;
    twitter?: string;
    telegram?: string;
    creator?: string;
  }): Promise<TokenRecord> {
    if (!input?.mint || typeof input.mint !== "string")
      throw new Error("mint is required");

    const validated = validateCreateTokenInput(input);
    if (!validated.ok) throw new Error(validated.error);

    const createdAt =
      input.createdAt && !Number.isNaN(Date.parse(input.createdAt))
        ? input.createdAt
        : new Date().toISOString();

    return {
      mint: input.mint,
      createdAt,
      ...validated.normalized,
    };
  }

  async listTrending(): Promise<TokenRecord[]> {
    // Placeholder: this will be replaced by your indexer + ranking algorithm.
    return [];
  }
}


