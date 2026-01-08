## WSL2 (Ubuntu) — reproducible `cargo test` + devnet deployment (Solana CLI only)

This guide avoids Windows file-locking/AV issues by building inside the **WSL2 filesystem** (ext4), not `C:\` (`/mnt/c`).

### 0) WSL2 prerequisites (Windows)

Install WSL2 + Ubuntu (run in **PowerShell as Admin**):

```powershell
wsl --install -d Ubuntu
```

Reboot if prompted, then open “Ubuntu” and finish user setup.

---

## 1) Put the repo inside the WSL filesystem (NOT `/mnt/c`)

Inside Ubuntu:

```bash
cd ~
sudo apt update
sudo apt install -y git

# Option A: clone fresh
git clone <YOUR_REPO_URL> pumpfun

# Option B: if your repo is on Windows already, copy it into WSL (example path)
# cp -r /mnt/c/Users/<you>/pumpfun ~/pumpfun

cd ~/pumpfun/program
```

**Why**: Windows AV/EDR commonly locks Rust build-script `.exe` artifacts, causing `os error 5` during `cargo test`. WSL ext4 avoids that.

---

## 2) Install build dependencies

```bash
sudo apt update
sudo apt install -y \
  build-essential pkg-config libssl-dev \
  curl ca-certificates \
  clang cmake \
  jq
```

---

## 3) Install Rust (rustup)

```bash
curl -sSf https://sh.rustup.rs | sh -s -- -y
source "$HOME/.cargo/env"

rustc --version
cargo --version
```

---

## 4) Install Solana CLI (devnet-compatible)

This repo targets `solana-program = 1.18.26`, so we install Solana CLI **v1.18.26** for consistency:

```bash
sh -c "$(curl -sSfL https://release.solana.com/v1.18.26/install)"
export PATH="$HOME/.local/share/solana/install/active_release/bin:$PATH"

solana --version
```

Optional: `spl-token` CLI is usually included with Solana releases; if not:

```bash
spl-token --version || true
```

---

## 5) Configure Solana for devnet + fund your keypair

```bash
solana config set --url https://api.devnet.solana.com

# Create a keypair if you don't have one
test -f ~/.config/solana/id.json || solana-keygen new --no-bip39-passphrase -o ~/.config/solana/id.json

solana address
solana airdrop 2
solana balance
```

---

## 6) Run unit tests (no validator)

From `~/pumpfun/program`:

```bash
cargo test
```

If tests pass here but fail on Windows with `build-script-build.exe` errors, it’s almost always AV/EDR locking. Keep building in WSL.

---

## 7) Build SBF (Solana program binary)

```bash
cargo build-sbf
```

Expected artifact:

```bash
ls -lah target/deploy/*.so
```

---

## 8) Deploy to devnet (Solana CLI only)

```bash
solana program deploy target/deploy/bonding_curve_program.so
```

This prints **Program Id**. Capture it:

```bash
PROGRAM_ID="<PASTE_PROGRAM_ID_HERE>"
echo "$PROGRAM_ID"
```

---

## 9) Verify deployment

```bash
solana program show "$PROGRAM_ID"
```

You should see it exists on devnet and is executable.

---

## 10) Wire Program ID into the app

In your project root, create/update `.env.local`:

```bash
NEXT_PUBLIC_SOLANA_NETWORK=devnet
NEXT_PUBLIC_SOLANA_RPC_URL=https://api.devnet.solana.com
NEXT_PUBLIC_CURVE_PROGRAM_ID=<YOUR_PROGRAM_ID>
```

---

## 11) Run the TypeScript smoke test (end-to-end instruction flow)

From the repo root (still inside WSL), install JS deps and run:

```bash
cd ~/pumpfun
npm install

# Use the same devnet program id you deployed
export NEXT_PUBLIC_CURVE_PROGRAM_ID="<YOUR_PROGRAM_ID>"

npm run smoke:devnet
```

Notes:
- The smoke test uses your Solana CLI keypair by default: `~/.config/solana/id.json`  
  Override with `SOLANA_KEYPAIR=/path/to/keypair.json`.
- To route protocol fees to a separate address, set `PROTOCOL_FEE_RECIPIENT=<PUBKEY>` (optional).

---

### Notes on Windows AV locking

If you build under `C:\` or `/mnt/c`, Windows Defender/EDR can lock newly produced Rust build-script executables, causing:
- `failed to link or copy ... build-script-build.exe`
- `Access is denied. (os error 5)`

Strong recommendation:
- Build and test inside **WSL filesystem** (`~/...`), not `/mnt/c/...`.


