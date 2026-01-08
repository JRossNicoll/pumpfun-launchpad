import { clusterApiUrl } from "@solana/web3.js";

export const SOLANA_RPC_URL =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? clusterApiUrl("devnet");

export const SOLANA_NETWORK =
  (process.env.NEXT_PUBLIC_SOLANA_NETWORK as
    | "devnet"
    | "testnet"
    | "mainnet-beta"
    | undefined) ?? "devnet";


