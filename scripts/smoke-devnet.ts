import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";

import {
  AntiSnipeActiveError,
  CurveProgramError,
  InsufficientCollateralError,
  InvalidPdaError,
  PausedError,
  SlippageExceededError,
} from "../src/sdk/curveErrors";
import {
  LaunchpadSdk,
  deriveCurveStatePda,
  deriveSolVaultPda,
  deriveVaultAta,
  deriveConfigPda,
} from "../src/sdk";

type KeypairWallet = {
  publicKey: PublicKey;
  sendTransaction: (
    tx: Transaction,
    connection: Connection,
    options?: { signers?: Keypair[] },
  ) => Promise<string>;
};

function readKeypairFromFile(filePath: string): Keypair {
  const raw = fs.readFileSync(filePath, "utf8");
  const secret = JSON.parse(raw) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}

function expandHome(p: string) {
  if (p.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}

function mkKeypairWallet(kp: Keypair): KeypairWallet {
  return {
    publicKey: kp.publicKey,
    sendTransaction: async (tx, connection, options) => {
      if (!tx.feePayer) tx.feePayer = kp.publicKey;
      if (!tx.recentBlockhash) {
        tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed"))
          .blockhash;
      }

      if (options?.signers?.length) tx.partialSign(...options.signers);
      tx.partialSign(kp);

      const sig = await connection.sendRawTransaction(tx.serialize(), {
        skipPreflight: false,
        preflightCommitment: "confirmed",
        maxRetries: 3,
      });
      return sig;
    },
  };
}

async function getLamports(connection: Connection, pubkey: PublicKey) {
  const info = await connection.getAccountInfo(pubkey, { commitment: "confirmed" });
  return info?.lamports ?? 0;
}

async function getTokenRaw(connection: Connection, ata: PublicKey) {
  const info = await connection.getAccountInfo(ata, { commitment: "confirmed" });
  if (!info) return 0n;
  const bal = await connection.getTokenAccountBalance(ata, "confirmed");
  return BigInt(bal.value.amount);
}

function fmtSol(lamports: bigint) {
  const LAMPORTS_PER_SOL = 1_000_000_000n;
  const whole = lamports / LAMPORTS_PER_SOL;
  const frac = lamports % LAMPORTS_PER_SOL;
  const fracStr = frac.toString().padStart(9, "0").replace(/0+$/, "");
  return fracStr ? `${whole.toString()}.${fracStr}` : whole.toString();
}

function fmtBig(n: bigint) {
  return n.toString();
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v;
}

function getProgramIdFromEnv(): PublicKey {
  const raw =
    process.env.NEXT_PUBLIC_CURVE_PROGRAM_ID ?? process.env.CURVE_PROGRAM_ID;
  if (!raw) {
    throw new Error(
      "Set NEXT_PUBLIC_CURVE_PROGRAM_ID (preferred) or CURVE_PROGRAM_ID before running the smoke test.",
    );
  }
  return new PublicKey(raw);
}

async function main() {
  const rpcUrl =
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL ??
    process.env.SOLANA_RPC_URL ??
    "https://api.devnet.solana.com";

  const programId = getProgramIdFromEnv();

  const keypairPath = expandHome(
    process.env.SOLANA_KEYPAIR ?? "~/.config/solana/id.json",
  );
  const payerKp = readKeypairFromFile(keypairPath);

  const connection = new Connection(rpcUrl, "confirmed");
  const wallet = mkKeypairWallet(payerKp);
  const sdk = new LaunchpadSdk(connection, wallet, { defaultCurveProgramId: programId });

  console.log("=== launchpad smoke test (devnet) ===");
  console.log("rpc:", rpcUrl);
  console.log("programId:", programId.toBase58());
  console.log("payer:", wallet.publicKey.toBase58());

  // Ensure payer has SOL.
  const payerBal = await connection.getBalance(wallet.publicKey, "confirmed");
  console.log("payer SOL:", payerBal / 1e9);
  if (payerBal < 0.5e9) {
    console.log("requesting airdrop(2 SOL)...");
    const sig = await connection.requestAirdrop(wallet.publicKey, 2_000_000_000);
    const conf = await connection.confirmTransaction(sig, "confirmed");
    console.log("airdrop sig:", sig, "slot:", conf.context.slot);
  }

  // Protocol fee recipient: optional separate pubkey; defaults to payer.
  const protocolFeeRecipient = (() => {
    const raw = process.env.PROTOCOL_FEE_RECIPIENT;
    if (!raw) return wallet.publicKey;
    return new PublicKey(raw);
  })();

  // Ensure protocol fee recipient exists (devnet faucet creates accounts).
  if (protocolFeeRecipient.toBase58() !== wallet.publicKey.toBase58()) {
    const lamports = await getLamports(connection, protocolFeeRecipient);
    if (lamports == 0) {
      console.log("funding protocol fee recipient (airdrop 0.1 SOL)...");
      const sig = await connection.requestAirdrop(protocolFeeRecipient, 100_000_000);
      const conf = await connection.confirmTransaction(sig, "confirmed");
      console.log("airdrop sig:", sig, "slot:", conf.context.slot);
    }
  }

  // 1) initialize_config (skip if exists)
  const configPda = deriveConfigPda(programId);
  const configInfo = await connection.getAccountInfo(configPda, { commitment: "confirmed" });
  if (!configInfo) {
    console.log("initialize_config...");
    const res = await sdk.initializeConfig({
      programId,
      protocolFeeBps: 50,
      creatorFeeBps: 50,
      protocolFeeRecipient,
      paused: false,
    });
    console.log("initialize_config sig:", res.signature, "slot:", res.slot);
  } else {
    const cfg = await sdk.fetchGlobalConfig(programId);
    console.log("config exists; skipping initialize_config");
    console.log("config.admin:", cfg.admin.toBase58());
    console.log("config.protocolFeeRecipient:", cfg.protocolFeeRecipient.toBase58());
    console.log("config.protocolFeeBps:", cfg.protocolFeeBps);
    console.log("config.creatorFeeBps:", cfg.creatorFeeBps);
    console.log("config.paused:", cfg.paused);
  }

  // 2) initialize_curve (mint + vaults + state)
  console.log("initialize_curve...");
  const init = await sdk.initializeCurve({
    programId,
    decimals: 6,
    totalSupplyTokens: 1_000_000n,
    basePriceLamports: 5_000n,
    slopeLamports: 10n,
    startTs: 0n,
    antiSnipeEndTs: 0n,
    antiSnipeMaxBuyLamports: 0n,
  });
  console.log("initialize_curve sig:", init.signature, "slot:", init.slot);
  console.log("mint:", init.mint.toBase58());
  console.log("curveState:", init.curveState.toBase58());
  console.log("solVault:", init.solVault.toBase58());
  console.log("vaultAta:", init.vaultAta.toBase58());

  const mint = init.mint;
  const userAta = getAssociatedTokenAddressSync(mint, wallet.publicKey);

  // 3) buy_exact_in
  console.log("buy_exact_in...");
  const lamportsIn = 10_000_000n; // 0.01 SOL
  const buy = await sdk.buyExactIn({
    programId,
    mint,
    lamportsIn,
    slippageBps: 100, // 1%
  });
  console.log("buy sig:", buy.signature, "slot:", buy.slot);
  console.log("buy.lamportsIn:", fmtSol(lamportsIn));
  console.log("buy.quote.tokensOutRaw:", fmtBig(buy.quote.tokensOutRaw));

  // 4) sell_exact_in (sell some back)
  console.log("sell_exact_in (partial)...");
  const curveAfterBuy = await sdk.fetchCurveState(programId, mint);
  const decimals = curveAfterBuy.decimals;
  const scale = 10n ** BigInt(decimals);

  const userTokensRawAfterBuy = await getTokenRaw(connection, userAta);
  const half = ((userTokensRawAfterBuy / 2n) / scale) * scale;
  const sellSome = half > 0n ? half : userTokensRawAfterBuy;

  const sell1 = await sdk.sellExactIn({
    programId,
    mint,
    tokensInRaw: sellSome,
    slippageBps: 100,
  });
  console.log("sell1 sig:", sell1.signature, "slot:", sell1.slot);
  console.log("sell1.tokensInRaw:", fmtBig(sell1.quote.tokensInRaw));

  // Sell remaining tokens so we can close (close requires sold_supply_raw == 0).
  const userTokensRawRemaining = await getTokenRaw(connection, userAta);
  if (userTokensRawRemaining > 0n) {
    console.log("sell_exact_in (remainder for close)...");
    const sell2 = await sdk.sellExactIn({
      programId,
      mint,
      tokensInRaw: userTokensRawRemaining,
      slippageBps: 100,
    });
    console.log("sell2 sig:", sell2.signature, "slot:", sell2.slot);
  }

  const curveBeforeClose = await sdk.fetchCurveState(programId, mint);
  console.log("sold_supply_raw before close:", curveBeforeClose.soldSupplyRaw.toString());

  // 5) close_curve
  console.log("close_curve...");
  const close = await sdk.closeCurve({
    programId,
    mint,
    destination: wallet.publicKey,
  });
  console.log("close sig:", close.signature, "slot:", close.slot);

  // Final balances
  console.log("=== final balances ===");
  const curveState = deriveCurveStatePda(programId, mint);
  const solVault = deriveSolVaultPda(programId, mint);
  const vaultAta = deriveVaultAta(mint, curveState);

  const userSol = BigInt(await connection.getBalance(wallet.publicKey, "confirmed"));
  const protocolSol = BigInt(await connection.getBalance(protocolFeeRecipient, "confirmed"));
  const solVaultLamports = BigInt(await getLamports(connection, solVault));

  const userToken = await getTokenRaw(connection, userAta);
  const vaultToken = await getTokenRaw(connection, vaultAta);

  console.log("user SOL:", fmtSol(userSol));
  console.log("protocolFeeRecipient SOL:", fmtSol(protocolSol));
  console.log("solVault lamports:", fmtSol(solVaultLamports));
  console.log("user ATA:", userAta.toBase58(), "tokenRaw:", fmtBig(userToken));
  console.log("vault ATA:", vaultAta.toBase58(), "tokenRaw:", fmtBig(vaultToken));
}

main().catch((err) => {
  console.error("smoke test failed");

  if (err instanceof SlippageExceededError) {
    console.error("CurveError: SlippageExceeded", err.code);
  } else if (err instanceof AntiSnipeActiveError) {
    console.error("CurveError: AntiSnipeLimit", err.code);
  } else if (err instanceof InsufficientCollateralError) {
    console.error("CurveError: InsufficientCollateral", err.code);
  } else if (err instanceof InvalidPdaError) {
    console.error("CurveError: InvalidPda", err.code);
  } else if (err instanceof PausedError) {
    console.error("CurveError: Paused", err.code);
  } else if (err instanceof CurveProgramError) {
    console.error("CurveProgramError:", err.curveError, "code:", err.code);
  } else {
    console.error(err);
  }

  if (err && typeof err === "object" && "logs" in (err as any)) {
    const logs = (err as any).logs as string[] | undefined;
    if (logs?.length) {
      console.error("logs:");
      for (const l of logs) console.error(l);
    }
  }

  process.exit(1);
});


