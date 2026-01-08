import type { ReactNode } from "react";

import { TopNav } from "@/components/TopNav";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <TopNav />
      <main className="mx-auto w-full max-w-6xl px-4 py-8">{children}</main>
      <footer className="border-t border-border py-10">
        <div className="mx-auto max-w-6xl px-4 text-sm text-muted">
          Built as a Pump-style launchpad template — bring your own program + backend.
        </div>
      </footer>
    </div>
  );
}


