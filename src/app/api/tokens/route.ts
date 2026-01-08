import { NextResponse } from "next/server";

import { tokenService } from "@/services";

export const runtime = "nodejs";

export async function GET() {
  // Placeholder endpoint: in a real implementation, use your indexer + ranking.
  const tokens = await tokenService.listTrending();
  return NextResponse.json(tokens, { status: 200 });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as unknown;
    // Placeholder endpoint: announce an on-chain minted token so the backend can index it.
    const token = await tokenService.announceToken(body as any);
    return NextResponse.json(
      {
        ok: false,
        error:
          "Placeholder: token announcement validated but not persisted yet. Implement DB/indexer wiring next.",
        validated: token,
      },
      { status: 501 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid request";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}


