## Pump-style launchpad (your branding, your backend, your program)

This repo is a **clean, original reimplementation template** inspired by the UX flows of token launchpads (trending feed → token detail → buy/sell → create token), built with **Next.js App Router + Tailwind**.

## Getting Started

### 1) Configure Solana RPC (Helius supported)

Create a `.env.local` in the project root (this file is ignored by git here) and set:

```bash
# devnet | testnet | mainnet-beta
NEXT_PUBLIC_SOLANA_NETWORK=devnet

# Example (Helius mainnet): https://mainnet.helius-rpc.com/?api-key=YOUR_API_KEY
NEXT_PUBLIC_SOLANA_RPC_URL=
```

If you already pasted an API key in chat, **rotate it** if you consider it sensitive (it’s effectively a secret).

### 2) Run the dev server

Then run:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## What’s implemented so far

- **Branding**: CSS token theme + `public/brand/logo.svg` + top nav shell
- **Pages**: Trending (`/`), Create (`/create`), Token detail (`/token/[mint]`), Profile (`/u/[address]`)
- **Wallet plumbing**: Wallet adapter provider + connect/disconnect UI

Next up: real backend routes + persistence + Solana program transaction builders.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Notes

- This template is meant to be **original** (not a byte-for-byte clone) and to integrate with **your own** Solana program + backend.  
- If you want me to match specific flows (fees, curve math, metadata rules), tell me your desired specs and I’ll implement them.
