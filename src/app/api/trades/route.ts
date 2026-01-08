import { NextResponse } from "next/server";

import { tradeService } from "@/services";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const body = (await req.json()) as any;
  const validated = await tradeService.validateIntent(body);
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 });

  // Placeholder: record / enqueue / broadcast. We only validate shape here.
  return NextResponse.json(
    {
      ok: false,
      error: "Placeholder: trade intent validated but not recorded/executed server-side yet.",
      validated: validated.normalized,
    },
    { status: 501 },
  );
}


