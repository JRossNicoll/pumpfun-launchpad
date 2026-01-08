import type { CreateTokenInput, TokenSummary } from "@/lib/types";

export type ApiError = { error: string };

export class LaunchpadClient {
  constructor(private readonly baseUrl = "") {}

  async listTokens(): Promise<TokenSummary[]> {
    const res = await fetch(`${this.baseUrl}/api/tokens`, {
      method: "GET",
      headers: { "content-type": "application/json" },
      cache: "no-store",
    });
    if (!res.ok) throw new Error("Failed to load tokens");
    return (await res.json()) as TokenSummary[];
  }

  async createToken(input: CreateTokenInput): Promise<TokenSummary> {
    const res = await fetch(`${this.baseUrl}/api/tokens`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const json = (await res.json()) as TokenSummary | ApiError;
    if (!res.ok) throw new Error("error" in json ? json.error : "Create failed");
    return json as TokenSummary;
  }
}


