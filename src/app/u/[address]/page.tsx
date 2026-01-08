import { shortAddress } from "@/lib/format";

export default function UserProfilePage({
  params,
}: {
  params: { address: string };
}) {
  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-border bg-card p-6">
        <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
        <div className="mt-2 font-mono text-sm text-muted">
          {shortAddress(params.address, 10, 10)}
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-6">
        <div className="text-sm font-semibold">Created tokens</div>
        <div className="mt-3 rounded-xl border border-border bg-background p-4 text-sm text-muted">
          Placeholder — this will come from your indexer/storage later.
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-6">
        <div className="text-sm font-semibold">Trades</div>
        <div className="mt-3 rounded-xl border border-border bg-background p-4 text-sm text-muted">
          Placeholder — wire to your indexer.
        </div>
      </section>
    </div>
  );
}


