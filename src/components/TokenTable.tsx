import Link from "next/link";

import type { TokenSummary } from "@/lib/types";
import { formatPct, formatUsd0, shortAddress } from "@/lib/format";

type Props = {
  tokens: TokenSummary[];
};

export function TokenTable({ tokens }: Props) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="text-sm font-semibold">Trending</div>
        <div className="text-xs text-muted">Demo data (wire to your indexer)</div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="text-xs text-muted">
            <tr className="border-b border-border">
              <th className="px-4 py-3 font-medium">Token</th>
              <th className="px-4 py-3 font-medium">Mint</th>
              <th className="px-4 py-3 font-medium">Mkt Cap</th>
              <th className="px-4 py-3 font-medium">24h Vol</th>
              <th className="px-4 py-3 font-medium">24h</th>
            </tr>
          </thead>
          <tbody>
            {tokens.map((t) => {
              const isUp = t.change24hPct >= 0;
              return (
                <tr
                  key={t.mint}
                  className="border-b border-border last:border-b-0 hover:bg-white/5"
                >
                  <td className="px-4 py-4">
                    <Link
                      href={`/token/${t.mint}`}
                      className="font-semibold text-foreground hover:underline"
                    >
                      {t.name}{" "}
                      <span className="font-mono text-xs text-muted">
                        {t.symbol}
                      </span>
                    </Link>
                    <div className="mt-1 truncate text-xs text-muted">
                      {t.description}
                    </div>
                  </td>
                  <td className="px-4 py-4 font-mono text-xs text-muted">
                    {shortAddress(t.mint)}
                  </td>
                  <td className="px-4 py-4">{formatUsd0(t.marketCapUsd)}</td>
                  <td className="px-4 py-4">{formatUsd0(t.volume24hUsd)}</td>
                  <td
                    className={`px-4 py-4 font-medium ${
                      isUp ? "text-success" : "text-danger"
                    }`}
                  >
                    {formatPct(t.change24hPct)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}


