"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";

import { Button } from "@/components/ui/Button";
import { shortAddress } from "@/lib/format";

export function ConnectWalletButton() {
  const { connected, publicKey, disconnect } = useWallet();
  const { setVisible } = useWalletModal();

  if (!connected) {
    return (
      <Button variant="outline" onClick={() => setVisible(true)}>
        Connect wallet
      </Button>
    );
  }

  const address = publicKey?.toBase58() ?? "";

  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" onClick={() => setVisible(true)}>
        {shortAddress(address, 4, 4)}
      </Button>
      <Button variant="ghost" onClick={() => void disconnect()}>
        Disconnect
      </Button>
    </div>
  );
}


