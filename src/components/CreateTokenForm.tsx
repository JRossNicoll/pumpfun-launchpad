"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";

import { Button } from "@/components/ui/Button";
import { LaunchpadSdk } from "@/sdk/LaunchpadSdk";

type FormState = {
  name: string;
  symbol: string;
  description: string;
  imageUrl: string;
  website: string;
  twitter: string;
  telegram: string;
};

export function CreateTokenForm() {
  const router = useRouter();
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [state, setState] = useState<FormState>({
    name: "",
    symbol: "",
    description: "",
    imageUrl: "",
    website: "",
    twitter: "",
    telegram: "",
  });

  return (
    <form
      className="rounded-2xl border border-border bg-card p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!publicKey) {
          alert("Please connect your wallet first.");
          return;
        }

        if (isSubmitting) return;
        setIsSubmitting(true);

        try {
          const sdk = new LaunchpadSdk(connection, {
            publicKey,
            sendTransaction,
          });

          const curveProgramIdStr = process.env.NEXT_PUBLIC_CURVE_PROGRAM_ID;

          const created = curveProgramIdStr
            ? await sdk.initializeCurve({
                programId: new PublicKey(curveProgramIdStr),
                decimals: 6,
                totalSupplyTokens: 1_000_000_000n,
                basePriceLamports: LaunchpadSdk.defaultLinearCurve(6).basePriceLamports,
                slopeLamports: LaunchpadSdk.defaultLinearCurve(6).slopeLamports,
              })
            : await sdk.createFungibleMint({
                ...state,
                creator: publicKey.toBase58(),
              });

          // Optional (placeholder): announce to backend for indexing/validation.
          void fetch("/api/tokens", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              ...state,
              creator: publicKey.toBase58(),
              mint: created.mint.toBase58(),
              createdAt: new Date().toISOString(),
            }),
          }).catch(() => {});

          router.push(`/token/${created.mint.toBase58()}`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Create failed";
          alert(msg);
        } finally {
          setIsSubmitting(false);
        }
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Name" required>
          <input
            className="h-11 w-full rounded-xl border border-border bg-background px-4 text-sm outline-none focus:border-brand/60"
            value={state.name}
            onChange={(e) => setState((s) => ({ ...s, name: e.target.value }))}
            placeholder="My Token"
            required
          />
        </Field>

        <Field label="Symbol" required>
          <input
            className="h-11 w-full rounded-xl border border-border bg-background px-4 text-sm outline-none focus:border-brand/60"
            value={state.symbol}
            onChange={(e) =>
              setState((s) => ({ ...s, symbol: e.target.value.toUpperCase() }))
            }
            placeholder="TICKER"
            required
            maxLength={10}
          />
        </Field>

        <div className="md:col-span-2">
          <Field label="Description" required>
            <textarea
              className="min-h-28 w-full resize-y rounded-xl border border-border bg-background px-4 py-3 text-sm outline-none focus:border-brand/60"
              value={state.description}
              onChange={(e) =>
                setState((s) => ({ ...s, description: e.target.value }))
              }
              placeholder="What is this token about?"
              required
            />
          </Field>
        </div>

        <div className="md:col-span-2">
          <Field label="Image URL">
            <input
              className="h-11 w-full rounded-xl border border-border bg-background px-4 text-sm outline-none focus:border-brand/60"
              value={state.imageUrl}
              onChange={(e) =>
                setState((s) => ({ ...s, imageUrl: e.target.value }))
              }
              placeholder="https://…"
            />
          </Field>
        </div>

        <Field label="Website">
          <input
            className="h-11 w-full rounded-xl border border-border bg-background px-4 text-sm outline-none focus:border-brand/60"
            value={state.website}
            onChange={(e) =>
              setState((s) => ({ ...s, website: e.target.value }))
            }
            placeholder="https://…"
          />
        </Field>

        <Field label="Twitter / X">
          <input
            className="h-11 w-full rounded-xl border border-border bg-background px-4 text-sm outline-none focus:border-brand/60"
            value={state.twitter}
            onChange={(e) =>
              setState((s) => ({ ...s, twitter: e.target.value }))
            }
            placeholder="@handle"
          />
        </Field>

        <Field label="Telegram">
          <input
            className="h-11 w-full rounded-xl border border-border bg-background px-4 text-sm outline-none focus:border-brand/60"
            value={state.telegram}
            onChange={(e) =>
              setState((s) => ({ ...s, telegram: e.target.value }))
            }
            placeholder="t.me/…"
          />
        </Field>
      </div>

      <div className="mt-6 flex items-center justify-end gap-3">
        <Button variant="outline" type="reset" onClick={() => location.reload()}>
          Reset
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Creating…" : "Create"}
        </Button>
      </div>
    </form>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-2">
      <div className="flex items-center gap-2 text-sm font-medium">
        {label}
        {required ? <span className="text-danger">*</span> : null}
      </div>
      {children}
    </label>
  );
}


