import Link from "next/link";

import { BrandLogo } from "@/components/BrandLogo";
import { ConnectWalletButton } from "@/components/ConnectWalletButton";

export function TopNav() {
  return (
    <header className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
        <BrandLogo />

        <div className="flex-1">
          <div className="relative max-w-md">
            <input
              className="h-10 w-full rounded-xl border border-border bg-card px-4 text-sm text-foreground placeholder:text-muted outline-none focus:border-brand/60"
              placeholder="Search tokens or addresses…"
              aria-label="Search"
            />
          </div>
        </div>

        <nav className="hidden items-center gap-2 md:flex">
          <Link href="/" className="text-sm text-muted hover:text-foreground">
            Trending
          </Link>
          <Link href="/create" className="text-sm text-muted hover:text-foreground">
            Create
          </Link>
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/create"
            className="hidden h-11 items-center justify-center rounded-xl bg-brand px-4 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand/90 md:inline-flex"
          >
            Create token
          </Link>
          <ConnectWalletButton />
        </div>
      </div>
    </header>
  );
}


