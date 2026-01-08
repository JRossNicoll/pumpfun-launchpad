import { CreateTokenForm } from "@/components/CreateTokenForm";

export default function CreatePage() {
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Create a token</h1>
        <p className="text-sm text-muted">
          This form will mint an SPL token + register metadata and initialize your
          bonding curve (once we wire the on-chain program).
        </p>
      </header>

      <CreateTokenForm />
    </div>
  );
}


