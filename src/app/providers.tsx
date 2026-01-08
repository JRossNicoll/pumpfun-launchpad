"use client";

import { useMemo } from "react";

import { WalletAdapterNetwork } from "@solana/wallet-adapter-base";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import {
  PhantomWalletAdapter,
  SolflareWalletAdapter,
} from "@solana/wallet-adapter-wallets";

import { SOLANA_NETWORK, SOLANA_RPC_URL } from "@/config/solana";

function toWalletAdapterNetwork(
  network: "devnet" | "testnet" | "mainnet-beta",
): WalletAdapterNetwork {
  switch (network) {
    case "mainnet-beta":
      return WalletAdapterNetwork.Mainnet;
    case "testnet":
      return WalletAdapterNetwork.Testnet;
    default:
      return WalletAdapterNetwork.Devnet;
  }
}

export function Providers({ children }: { children: React.ReactNode }) {
  const endpoint = SOLANA_RPC_URL;
  const network = toWalletAdapterNetwork(SOLANA_NETWORK);

  const wallets = useMemo(
    () => [
      new PhantomWalletAdapter(),
      new SolflareWalletAdapter({ network }),
    ],
    [network],
  );

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}


