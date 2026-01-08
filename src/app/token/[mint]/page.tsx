import { notFound } from "next/navigation";

import { TradeWidget } from "@/components/TradeWidget";
import { formatPct, formatUsd0, shortAddress } from "@/lib/format";
import { mockTokens } from "@/lib/mock/tokens";
import { PublicKey } from "@solana/web3.js";

export default async function TokenPage({ params }: { params: { mint: string } }) {
  let mintPk: PublicKey;
  try {
    mintPk = new PublicKey(params.mint);
  } catch {
    return notFound();
  }

  const token = mockTokens.find((t) => t.mint === params.mint);

  const isUp = (token?.change24hPct ?? 0) >= 0;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="space-y-6">
        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">
                {token?.name ?? "Token"}{" "}
                <span className="font-mono text-sm text-muted">
                  {token?.symbol ?? "—"}
                </span>
              </h1>
              <div className="mt-1 font-mono text-xs text-muted">
                Mint: {shortAddress(mintPk.toBase58(), 8, 8)}
              </div>
              <p className="mt-3 text-sm text-muted">
                {token?.description ??
                  "Metadata rendering is intentionally minimal for now. We’ll fetch on-chain metadata next."}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-background px-4 py-3 text-sm">
              <div className="flex items-center justify-between gap-6">
                <div className="text-muted">Mkt cap</div>
                <div className="font-semibold">
                  {formatUsd0(token?.marketCapUsd ?? 0)}
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between gap-6">
                <div className="text-muted">24h</div>
                <div className={isUp ? "font-semibold text-success" : "font-semibold text-danger"}>
                  {formatPct(token?.change24hPct ?? 0)}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="text-sm font-semibold">Chart</div>
          <div className="mt-3 flex h-64 items-center justify-center rounded-xl border border-border bg-background text-sm text-muted">
            Chart placeholder (wire to your indexer + pricing model)
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="text-sm font-semibold">Recent activity</div>
          <div className="mt-3 rounded-xl border border-border bg-background p-4 text-sm text-muted">
            Activity feed placeholder
          </div>
        </section>
      </div>

      <aside className="space-y-6">
        <TradeWidget mint={mintPk.toBase58()} />

        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="text-sm font-semibold">Links</div>
          <div className="mt-3 space-y-2 text-sm">
            <a className="block text-muted hover:text-foreground" href="#">
              View on explorer
            </a>
            <a className="block text-muted hover:text-foreground" href="#">
              Copy mint ({shortAddress(mintPk.toBase58())})
            </a>
          </div>
        </section>
      </aside>
    </div>
  );
}


