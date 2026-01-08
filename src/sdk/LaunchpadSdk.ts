import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import {
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountInstruction,
  createInitializeMint2Instruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";

import type { CreateTokenInput } from "@/lib/types";
import {
  costToBuyWholeTokens,
  pow10,
  quoteBuyExactIn,
  quoteSellExactIn,
  refundForSellWholeTokens,
  type LinearCurveParams,
  type LinearCurveState,
} from "@/core/curve/linear";
import {
  buildCloseCurveInstruction,
  buildBuyExactInInstruction,
  buildInitializeConfigInstruction,
  buildInitializeCurveInstruction,
  buildSellExactInInstruction,
  buildUpdateConfigInstruction,
  deriveConfigPda,
  deriveCurveStatePda,
  deriveSolVaultPda,
  deriveVaultAta,
} from "@/sdk/curveProgram";
import { decodeCurveState, decodeGlobalConfig } from "@/sdk/accounts";
import { decodeCurveProgramError } from "@/sdk/curveErrors";

export type CreateMintArgs = CreateTokenInput & {
  decimals?: number;
  /**
   * Whole-token supply to mint to the creator's ATA.
   * Note: bonding curve platforms often mint to a program-owned reserve instead;
   * you can swap this out once your curve program is in place.
   */
  initialSupplyTokens?: bigint;
};

export type CreateMintResult = {
  mint: PublicKey;
  signature: string;
  slot: number;
  decimals: number;
  mintedRaw: bigint;
};

export type WalletSender = {
  publicKey: PublicKey;
  sendTransaction: (
    transaction: Transaction,
    connection: Connection,
    options?: { signers?: Keypair[] },
  ) => Promise<string>;
};

export type InitializeCurveTxArgs = {
  programId: PublicKey;
  creator?: PublicKey;
  decimals?: number;
  totalSupplyTokens?: bigint;
  basePriceLamports?: bigint;
  slopeLamports?: bigint;
  startTs?: bigint;
  antiSnipeEndTs?: bigint;
  antiSnipeMaxBuyLamports?: bigint;
};

export type InitializeCurveTxResult = {
  tx: Transaction;
  mintKeypair: Keypair;
  mint: PublicKey;
  config: PublicKey;
  curveState: PublicKey;
  solVault: PublicKey;
  vaultAta: PublicKey;
  decimals: number;
  totalSupplyRaw: bigint;
};

export type InitializeCurveResult = Omit<InitializeCurveTxResult, "tx" | "mintKeypair"> & {
  signature: string;
  slot: number;
};

/**
 * Launchpad SDK (v1)
 *
 * **Stability note**: treat this file's public exports as **SDK v1**.
 * Avoid renaming public methods/params after smoke tests lock in the interface.
 *
 * Clean SDK surface area:
 * - Mint flow (SPL mint + initial supply)
 * - Bonding curve quotes (pure math)
 * - Trade transaction building (matches the proposed curve program spec)
 */
export class LaunchpadSdk {
  /** SDK version string (protocol v1). */
  static readonly VERSION = "v1" as const;

  /** Optional default curve program id (read from env if present). */
  readonly defaultCurveProgramId?: PublicKey;

  constructor(
    readonly connection: Connection,
    readonly wallet: WalletSender,
    opts?: { defaultCurveProgramId?: PublicKey },
  ) {
    this.defaultCurveProgramId =
      opts?.defaultCurveProgramId ?? LaunchpadSdk.curveProgramIdFromEnv() ?? undefined;
  }

  /**
   * Read curve program id from env vars.
   *
   * - Browser/Next: `NEXT_PUBLIC_CURVE_PROGRAM_ID`
   * - Node scripts: `CURVE_PROGRAM_ID` (or `NEXT_PUBLIC_CURVE_PROGRAM_ID`)
   */
  static curveProgramIdFromEnv(): PublicKey | null {
    const raw =
      process.env.NEXT_PUBLIC_CURVE_PROGRAM_ID ?? process.env.CURVE_PROGRAM_ID;
    if (!raw) return null;
    try {
      return new PublicKey(raw);
    } catch {
      return null;
    }
  }

  private resolveProgramId(programId?: PublicKey): PublicKey {
    const fromEnv = this.defaultCurveProgramId ?? LaunchpadSdk.curveProgramIdFromEnv();
    const pid = programId ?? fromEnv;
    if (!pid) {
      throw new Error(
        "Missing curve program id. Pass programId explicitly or set NEXT_PUBLIC_CURVE_PROGRAM_ID / CURVE_PROGRAM_ID.",
      );
    }
    return pid;
  }

  private async sendAndConfirm(
    tx: Transaction,
    args?: {
      programId?: PublicKey;
      signers?: Keypair[];
    },
  ): Promise<{ signature: string; slot: number }> {
    const signature = await this.wallet.sendTransaction(tx, this.connection, {
      signers: args?.signers,
    });

    const conf = await this.connection.confirmTransaction(signature, "confirmed");
    const slot = conf.context.slot;

    if (conf.value.err) {
      const txInfo = await this.connection.getTransaction(signature, {
        commitment: "confirmed",
        maxSupportedTransactionVersion: 0,
      });
      const logs = txInfo?.meta?.logMessages ?? undefined;
      const decoded = decodeCurveProgramError({
        programId: args?.programId,
        signature,
        logs,
      });
      if (decoded) throw decoded;

      const err = new Error(`Transaction failed: ${signature}`);
      (err as any).logs = logs;
      throw err;
    }

    return { signature, slot };
  }

  /**
   * Create a plain SPL token mint and mint an initial supply to the wallet's ATA.
   *
   * Note: This is **not** the curve initialization flow. For curve mints, use `initializeCurve`.
   */
  async createFungibleMint(args: CreateMintArgs): Promise<CreateMintResult> {
    const decimals = args.decimals ?? 6;
    const initialSupplyTokens = args.initialSupplyTokens ?? 1_000_000_000n;
    const scale = pow10(decimals);
    const mintedRaw = initialSupplyTokens * scale;

    const mint = Keypair.generate();
    const payer = this.wallet.publicKey;

    const lamports = await this.connection.getMinimumBalanceForRentExemption(
      MINT_SIZE,
    );

    const ata = getAssociatedTokenAddressSync(mint.publicKey, payer);

    const tx = new Transaction().add(
      SystemProgram.createAccount({
        fromPubkey: payer,
        newAccountPubkey: mint.publicKey,
        lamports,
        space: MINT_SIZE,
        programId: TOKEN_PROGRAM_ID,
      }),
      createInitializeMint2Instruction(
        mint.publicKey,
        decimals,
        payer, // mint authority
        null, // freeze authority
      ),
      createAssociatedTokenAccountInstruction(payer, ata, payer, mint.publicKey),
      createMintToInstruction(mint.publicKey, ata, payer, mintedRaw),
    );

    tx.feePayer = payer;
    tx.recentBlockhash = (await this.connection.getLatestBlockhash()).blockhash;

    // Wallet signs as fee payer + mint authority; mint keypair signs as new account.
    tx.partialSign(mint);
    const { signature, slot } = await this.sendAndConfirm(tx, { signers: [mint] });

    return { mint: mint.publicKey, signature, slot, decimals, mintedRaw };
  }

  /**
   * A reference linear bonding curve model used for deterministic quoting.
   * Replace this with your on-chain program's exact math.
   */
  static defaultLinearCurve(decimals = 6): LinearCurveParams {
    return {
      decimals,
      protocolFeeBps: 50, // 0.50%
      creatorFeeBps: 50, // 0.50%
      basePriceLamports: 5_000n, // 0.000005 SOL per token at start
      slopeLamports: 10n, // price increases by 10 lamports per token minted
    };
  }

  /** Quote `buy_exact_in` using the deterministic integer math model (client-side reference). */
  quoteBuyExactIn(params: LinearCurveParams, state: LinearCurveState, lamportsIn: bigint) {
    return quoteBuyExactIn(params, state, lamportsIn);
  }

  /** Quote `sell_exact_in` using the deterministic integer math model (client-side reference). */
  quoteSellExactIn(params: LinearCurveParams, state: LinearCurveState, tokensInRaw: bigint) {
    return quoteSellExactIn(params, state, tokensInRaw);
  }

  /** Helper for deterministic cost calculation (whole tokens). */
  costToBuyWholeTokens(params: LinearCurveParams, state: LinearCurveState, tokensOutWhole: bigint) {
    return costToBuyWholeTokens(params, state, tokensOutWhole);
  }

  /** Helper for deterministic refund calculation (whole tokens). */
  refundForSellWholeTokens(params: LinearCurveParams, state: LinearCurveState, tokensInWhole: bigint) {
    return refundForSellWholeTokens(params, state, tokensInWhole);
  }

  /** Fetch and decode `GlobalConfig` from chain (fixed layout). */
  async fetchGlobalConfig(programId: PublicKey) {
    const config = deriveConfigPda(programId);
    const info = await this.connection.getAccountInfo(config, { commitment: "confirmed" });
    if (!info) throw new Error(`GlobalConfig not found: ${config.toBase58()}`);
    return decodeGlobalConfig(Buffer.from(info.data));
  }

  /** Fetch and decode `CurveState` from chain (fixed layout). */
  async fetchCurveState(programId: PublicKey, mint: PublicKey) {
    const curveState = deriveCurveStatePda(programId, mint);
    const info = await this.connection.getAccountInfo(curveState, { commitment: "confirmed" });
    if (!info) throw new Error(`CurveState not found: ${curveState.toBase58()}`);
    return decodeCurveState(Buffer.from(info.data));
  }

  /**
   * Initialize the global config PDA (tag=0).
   *
   * If you already initialized config on devnet, you should skip calling this again.
   * Use `fetchGlobalConfig` to detect presence.
   */
  async initializeConfig(args: {
    programId?: PublicKey;
    protocolFeeBps: number;
    creatorFeeBps: number;
    protocolFeeRecipient: PublicKey;
    paused?: boolean;
  }): Promise<{ signature: string; slot: number; config: PublicKey }> {
    const programId = this.resolveProgramId(args.programId);
    const admin = this.wallet.publicKey;
    const config = deriveConfigPda(programId);

    const tx = new Transaction().add(
      buildInitializeConfigInstruction({
        programId,
        admin,
        config,
        data: {
          protocolFeeBps: args.protocolFeeBps,
          creatorFeeBps: args.creatorFeeBps,
          protocolFeeRecipient: args.protocolFeeRecipient,
          paused: args.paused ?? false,
        },
      }),
    );

    tx.feePayer = admin;
    tx.recentBlockhash = (await this.connection.getLatestBlockhash("confirmed")).blockhash;

    const { signature, slot } = await this.sendAndConfirm(tx, { programId });
    return { signature, slot, config };
  }

  /**
   * Update the global config PDA (tag=1). Only the config admin may update.
   */
  async updateConfig(args: {
    programId?: PublicKey;
    protocolFeeBps: number;
    creatorFeeBps: number;
    protocolFeeRecipient: PublicKey;
    paused?: boolean;
  }): Promise<{ signature: string; slot: number; config: PublicKey }> {
    const programId = this.resolveProgramId(args.programId);
    const admin = this.wallet.publicKey;
    const config = deriveConfigPda(programId);

    const tx = new Transaction().add(
      buildUpdateConfigInstruction({
        programId,
        admin,
        config,
        data: {
          protocolFeeBps: args.protocolFeeBps,
          creatorFeeBps: args.creatorFeeBps,
          protocolFeeRecipient: args.protocolFeeRecipient,
          paused: args.paused ?? false,
        },
      }),
    );

    tx.feePayer = admin;
    tx.recentBlockhash = (await this.connection.getLatestBlockhash("confirmed")).blockhash;

    const { signature, slot } = await this.sendAndConfirm(tx, { programId });
    return { signature, slot, config };
  }

  /**
   * Builds a single-transaction initialize flow:
   * - create SPL mint account
   * - initialize mint with mintAuthority = CurveState PDA
   * - create vault ATA owned by CurveState PDA
   * - call initialize_curve (program creates CurveState + SOL vault, mints total supply to vault ATA, revokes mint authority)
   */
  async buildInitializeCurveTx(args: InitializeCurveTxArgs): Promise<InitializeCurveTxResult> {
    const payer = this.wallet.publicKey;
    const creator = args.creator ?? payer;
    const decimals = args.decimals ?? 6;

    const defaults = LaunchpadSdk.defaultLinearCurve(decimals);
    const totalSupplyTokens = args.totalSupplyTokens ?? 1_000_000_000n;
    const scale = pow10(decimals);
    const totalSupplyRaw = totalSupplyTokens * scale;
    const basePriceLamports = args.basePriceLamports ?? defaults.basePriceLamports;
    const slopeLamports = args.slopeLamports ?? defaults.slopeLamports;

    const mintKeypair = Keypair.generate();
    const mint = mintKeypair.publicKey;

    const config = deriveConfigPda(args.programId);
    const curveState = deriveCurveStatePda(args.programId, mint);
    const solVault = deriveSolVaultPda(args.programId, mint);
    const vaultAta = deriveVaultAta(mint, curveState);

    const lamportsForMint = await this.connection.getMinimumBalanceForRentExemption(
      MINT_SIZE,
    );

    const tx = new Transaction().add(
      SystemProgram.createAccount({
        fromPubkey: payer,
        newAccountPubkey: mint,
        lamports: lamportsForMint,
        space: MINT_SIZE,
        programId: TOKEN_PROGRAM_ID,
      }),
      createInitializeMint2Instruction(
        mint,
        decimals,
        curveState, // mint authority is the CurveState PDA
        null, // freeze authority
      ),
      createAssociatedTokenAccountInstruction(payer, vaultAta, curveState, mint),
      buildInitializeCurveInstruction({
        programId: args.programId,
        payer,
        creator,
        mint,
        config,
        curveState,
        solVault,
        vaultAta,
        data: {
          decimals,
          totalSupplyRaw,
          basePriceLamports,
          slopeLamports,
          startTs: args.startTs,
          antiSnipeEndTs: args.antiSnipeEndTs,
          antiSnipeMaxBuyLamports: args.antiSnipeMaxBuyLamports,
        },
      }),
    );

    tx.feePayer = payer;
    tx.recentBlockhash = (await this.connection.getLatestBlockhash("confirmed")).blockhash;

    // Mint account creation requires the mint keypair to sign.
    tx.partialSign(mintKeypair);

    return {
      tx,
      mintKeypair,
      mint,
      config,
      curveState,
      solVault,
      vaultAta,
      decimals,
      totalSupplyRaw,
    };
  }

  async initializeCurve(args: InitializeCurveTxArgs): Promise<InitializeCurveResult> {
    const built = await this.buildInitializeCurveTx(args);
    const { signature, slot } = await this.sendAndConfirm(built.tx, {
      programId: args.programId,
      signers: [built.mintKeypair],
    });
    const { tx: _tx, mintKeypair: _kp, ...rest } = built;
    return { ...rest, signature, slot };
  }

  private async ensureAtaExists(ata: PublicKey, payer: PublicKey, owner: PublicKey, mint: PublicKey) {
    const info = await this.connection.getAccountInfo(ata, { commitment: "confirmed" });
    if (info) return null;
    return createAssociatedTokenAccountInstruction(payer, ata, owner, mint);
  }

  /**
   * Trade transaction builder matching the proposed curve spec.
   *
   * For auditability, the instruction accounts include the explicit protocol+creator
   * fee recipients, which are validated on-chain against the config + curve state.
   */
  async buildCurveTradeTx(_args: {
    programId: PublicKey;
    mint: PublicKey;
    side: "buy" | "sell";
    amountIn: bigint;
    minOut: bigint;
  }): Promise<Transaction> {
    const user = this.wallet.publicKey;
    const configPda = deriveConfigPda(_args.programId);
    const curveStatePda = deriveCurveStatePda(_args.programId, _args.mint);
    const solVaultPda = deriveSolVaultPda(_args.programId, _args.mint);
    const vaultAta = deriveVaultAta(_args.mint, curveStatePda);
    const userAta = getAssociatedTokenAddressSync(_args.mint, user);

    const [config, curve] = await Promise.all([
      this.fetchGlobalConfig(_args.programId),
      this.fetchCurveState(_args.programId, _args.mint),
    ]);

    const tx = new Transaction();

    const maybeCreateAta = await this.ensureAtaExists(userAta, user, user, _args.mint);
    if (maybeCreateAta) tx.add(maybeCreateAta);

    if (_args.side === "buy") {
      tx.add(
        buildBuyExactInInstruction({
          programId: _args.programId,
          user,
          mint: _args.mint,
          config: configPda,
          curveState: curveStatePda,
          solVault: solVaultPda,
          vaultAta,
          userAta,
          protocolFeeRecipient: config.protocolFeeRecipient,
          creatorFeeRecipient: curve.creator,
          data: { lamportsIn: _args.amountIn, minTokensOutRaw: _args.minOut },
        }),
      );
    } else {
      tx.add(
        buildSellExactInInstruction({
          programId: _args.programId,
          user,
          mint: _args.mint,
          config: configPda,
          curveState: curveStatePda,
          solVault: solVaultPda,
          vaultAta,
          userAta,
          protocolFeeRecipient: config.protocolFeeRecipient,
          creatorFeeRecipient: curve.creator,
          data: { tokensInRaw: _args.amountIn, minLamportsOut: _args.minOut },
        }),
      );
    }

    tx.feePayer = user;
    tx.recentBlockhash = (await this.connection.getLatestBlockhash("confirmed")).blockhash;
    return tx;
  }

  /**
   * Execute `buy_exact_in` end-to-end:
   * - fetch config + curve state
   * - compute deterministic quote
   * - build tx with slippage floor
   * - send + confirm
   */
  async buyExactIn(args: {
    programId?: PublicKey;
    mint: PublicKey;
    lamportsIn: bigint;
    slippageBps?: number;
  }): Promise<{
    signature: string;
    slot: number;
    minTokensOutRaw: bigint;
    quote: ReturnType<typeof quoteBuyExactIn>;
  }> {
    const programId = this.resolveProgramId(args.programId);
    const [config, curve] = await Promise.all([
      this.fetchGlobalConfig(programId),
      this.fetchCurveState(programId, args.mint),
    ]);

    const params: LinearCurveParams = {
      decimals: curve.decimals,
      protocolFeeBps: config.protocolFeeBps,
      creatorFeeBps: config.creatorFeeBps,
      basePriceLamports: BigInt(curve.basePriceLamports),
      slopeLamports: BigInt(curve.slopeLamports),
    };
    const state: LinearCurveState = { supplyRaw: BigInt(curve.soldSupplyRaw) };

    const quote = quoteBuyExactIn(params, state, args.lamportsIn);
    const slippage = BigInt(args.slippageBps ?? 100);
    const minTokensOutRaw =
      (quote.tokensOutRaw * (10_000n - slippage)) / 10_000n;

    const tx = await this.buildCurveTradeTx({
      programId,
      mint: args.mint,
      side: "buy",
      amountIn: args.lamportsIn,
      minOut: minTokensOutRaw,
    });

    const { signature, slot } = await this.sendAndConfirm(tx, { programId });
    return { signature, slot, minTokensOutRaw, quote };
  }

  /**
   * Execute `sell_exact_in` end-to-end:
   * - fetch config + curve state
   * - compute deterministic quote
   * - build tx with slippage floor (net SOL out)
   * - send + confirm
   */
  async sellExactIn(args: {
    programId?: PublicKey;
    mint: PublicKey;
    tokensInRaw: bigint;
    slippageBps?: number;
  }): Promise<{
    signature: string;
    slot: number;
    minLamportsOut: bigint;
    quote: ReturnType<typeof quoteSellExactIn>;
  }> {
    const programId = this.resolveProgramId(args.programId);
    const [config, curve] = await Promise.all([
      this.fetchGlobalConfig(programId),
      this.fetchCurveState(programId, args.mint),
    ]);

    const params: LinearCurveParams = {
      decimals: curve.decimals,
      protocolFeeBps: config.protocolFeeBps,
      creatorFeeBps: config.creatorFeeBps,
      basePriceLamports: BigInt(curve.basePriceLamports),
      slopeLamports: BigInt(curve.slopeLamports),
    };
    const state: LinearCurveState = { supplyRaw: BigInt(curve.soldSupplyRaw) };

    const quote = quoteSellExactIn(params, state, args.tokensInRaw);
    const slippage = BigInt(args.slippageBps ?? 100);
    const minLamportsOut =
      (quote.userReceivesLamports * (10_000n - slippage)) / 10_000n;

    const tx = await this.buildCurveTradeTx({
      programId,
      mint: args.mint,
      side: "sell",
      amountIn: quote.tokensInRaw,
      minOut: minLamportsOut,
    });

    const { signature, slot } = await this.sendAndConfirm(tx, { programId });
    return { signature, slot, minLamportsOut, quote };
  }

  /**
   * Close a curve (tag=5). Requires `sold_supply_raw == 0` on-chain.
   *
   * This method enforces the precondition client-side for a clearer failure mode.
   */
  async closeCurve(args: {
    programId?: PublicKey;
    mint: PublicKey;
    destination?: PublicKey;
  }): Promise<{ signature: string; slot: number }> {
    const programId = this.resolveProgramId(args.programId);
    const authority = this.wallet.publicKey;
    const destination = args.destination ?? authority;

    const curve = await this.fetchCurveState(programId, args.mint);
    if (curve.soldSupplyRaw !== 0n) {
      throw new Error(
        `close_curve requires sold_supply_raw == 0 (current=${curve.soldSupplyRaw.toString()})`,
      );
    }

    const destinationAta = getAssociatedTokenAddressSync(args.mint, destination);
    const tx = new Transaction();

    const maybeCreateDestAta = await this.ensureAtaExists(
      destinationAta,
      authority,
      destination,
      args.mint,
    );
    if (maybeCreateDestAta) tx.add(maybeCreateDestAta);

    tx.add(
      buildCloseCurveInstruction({
        programId,
        authority,
        destination,
        mint: args.mint,
      }),
    );

    tx.feePayer = authority;
    tx.recentBlockhash = (await this.connection.getLatestBlockhash("confirmed")).blockhash;

    return await this.sendAndConfirm(tx, { programId });
  }
}


