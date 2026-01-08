import type { TokenSummary } from "@/lib/types";
import { TokenTable } from "@/components/TokenTable";
import { mockTokens } from "@/lib/mock/tokens";

export default function Home() {
  const items = mockTokens;

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-border bg-card p-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          Fair-launch tokens with a bonding curve
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          This is a clean reimplementation template: your branding, your backend,
          your program. Next up we’ll wire real Solana + API flows.
        </p>
      </section>

      <TrendingSection tokens={items} />
    </div>
  );
}

function TrendingSection({ tokens }: { tokens: TokenSummary[] }) {
  return <TokenTable tokens={tokens} />;
}
