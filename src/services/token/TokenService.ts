import type { CreateTokenInput } from "@/lib/types";

export type TokenRecord = CreateTokenInput & {
  mint: string;
  createdAt: string;
};

export type CreateTokenAnnouncement = CreateTokenInput & {
  mint: string;
  createdAt?: string;
};

export interface TokenService {
  /**
   * Placeholder: in a real implementation this would persist and/or index a newly minted token.
   * For now, we only validate and return a normalized record.
   */
  announceToken(input: CreateTokenAnnouncement): Promise<TokenRecord>;

  /**
   * Placeholder: list tokens from storage or an indexer.
   */
  listTrending(): Promise<TokenRecord[]>;
}


