"use client";

import { useMemo, useState } from "react";

import { PublicKey } from "@solana/web3.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";

import { Button } from "@/components/ui/Button";
import { LaunchpadSdk } from "@/sdk/LaunchpadSdk";
import {
  formatLamportsToSol,
  formatRawUnitsToDecimal,
  parseDecimalToRawUnits,
  parseSolToLamports,
} from "@/lib/solana/units";
import { quoteBuyExactIn, quoteSellExactIn } from "@/core/curve/linear";

type Props = {
  mint: string;
};

export function TradeWidget({ mint }: Props) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();

  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");

  const estimate = useMemo(() => {
    const params = LaunchpadSdk.defaultLinearCurve(6);
    const state = { supplyRaw: 0n };

    if (side === "buy") {
      const lamportsIn = parseSolToLamports(amount);
      if (lamportsIn == null || lamportsIn <= 0n) return null;
      const q = quoteBuyExactIn(params, state, lamportsIn);
      return {
        label: `Estimated tokens out: ${formatRawUnitsToDecimal(q.tokensOutRaw, params.decimals)}`,
      };
    }

    const tokensInRaw = parseDecimalToRawUnits(amount, params.decimals);
    if (tokensInRaw == null || tokensInRaw <= 0n) return null;
    const q = quoteSellExactIn(params, state, tokensInRaw);
    return {
      label: `Estimated SOL out: ${formatLamportsToSol(q.userReceivesLamports)}`,
    };
  }, [amount, side]);

  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      <div className="flex items-center justify-between">
        <div className="text-sm font-semibold">Trade</div>
        <div className="font-mono text-xs text-muted">
          {mint.slice(0, 4)}…{mint.slice(-4)}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button
          variant={side === "buy" ? "primary" : "outline"}
          onClick={() => setSide("buy")}
        >
          Buy
        </Button>
        <Button
          variant={side === "sell" ? "primary" : "outline"}
          onClick={() => setSide("sell")}
        >
          Sell
        </Button>
      </div>

      <div className="mt-4 space-y-2">
        <label className="block text-sm font-medium">Amount</label>
        <input
          className="h-11 w-full rounded-xl border border-border bg-background px-4 text-sm outline-none focus:border-brand/60"
          placeholder={side === "buy" ? "SOL in" : "Token in"}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          inputMode="decimal"
        />
        <div className="text-xs text-muted">
          {estimate == null ? "Enter an amount to see an estimate." : estimate.label}
        </div>
      </div>

      <div className="mt-6">
        <Button
          className="w-full"
          onClick={async () => {
            if (!publicKey) return alert("Connect wallet first.");
            const programIdStr = process.env.NEXT_PUBLIC_CURVE_PROGRAM_ID;
            if (!programIdStr) {
              return alert("Set NEXT_PUBLIC_CURVE_PROGRAM_ID to enable tx building.");
            }

            const params = LaunchpadSdk.defaultLinearCurve(6);
            const state = { supplyRaw: 0n };

            const sdk = new LaunchpadSdk(connection, { publicKey, sendTransaction });
            const mintPk = new PublicKey(mint);
            const programId = new PublicKey(programIdStr);
            const slippageBps = 100n; // 1% default

            if (side === "buy") {
              const lamportsIn = parseSolToLamports(amount);
              if (lamportsIn == null || lamportsIn <= 0n)
                return alert("Enter SOL amount (e.g. 0.1).");

              const q = sdk.quoteBuyExactIn(params, state, lamportsIn);
              const minOut = (q.tokensOutRaw * (10_000n - slippageBps)) / 10_000n;
              const tx = await sdk.buildCurveTradeTx({
                programId,
                mint: mintPk,
                side: "buy",
                amountIn: lamportsIn,
                minOut,
              });
              alert(
                `Built buy tx (${tx.instructions.length} ix). minOut=${minOut.toString()}`,
              );
              return;
            }

            const tokensInRaw = parseDecimalToRawUnits(amount, params.decimals);
            if (tokensInRaw == null || tokensInRaw <= 0n)
              return alert("Enter token amount (e.g. 1000).");

            const q = sdk.quoteSellExactIn(params, state, tokensInRaw);
            const minOut = (q.userReceivesLamports * (10_000n - slippageBps)) / 10_000n;
            const tx = await sdk.buildCurveTradeTx({
              programId,
              mint: mintPk,
              side: "sell",
              amountIn: q.tokensInRaw,
              minOut,
            });
            alert(
              `Built sell tx (${tx.instructions.length} ix). minOut=${minOut.toString()}`,
            );
          }}
        >
          {side === "buy" ? "Buy" : "Sell"}
        </Button>
      </div>
    </section>
  );
}


