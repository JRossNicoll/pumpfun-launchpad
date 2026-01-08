## Bonding curve program (non-Anchor)

This is a **tag-based, little-endian** Solana program implementing the bonding curve spec in `docs/bonding-curve-program-spec.md`.

### Run unit tests (no validator)

From `program/`:

```bash
cargo test
```

If you see Windows errors like `failed to link or copy ... build-script-build.exe (os error 5)`, that is typically caused by AV/endpoint protection locking/quarantining Rust build-script executables. Fix by:
- Adding an AV exclusion for your Cargo target directory, or
- Allowlisting `rustc.exe`, `cargo.exe`, and `link.exe`, or
- Building inside WSL2 (recommended for Solana SBF builds on Windows).

### Devnet deployment (recommended via WSL2 on Windows)

Solana **SBF program builds are not well-supported on native Windows**. Use WSL2 (Ubuntu) or a Linux environment.

1) Install Solana CLI in WSL and point it to devnet:

```bash
solana config set --url https://api.devnet.solana.com
solana airdrop 2
```

2) Build the program for SBF:

```bash
cargo build-sbf
```

3) Deploy:

```bash
solana program deploy target/deploy/bonding_curve_program.so
```

4) Wire the deployed program id into the app:

- Set `NEXT_PUBLIC_CURVE_PROGRAM_ID=<PROGRAM_ID>` in your `.env.local`

### Next steps after deployment

- Call `initialize_config` once to set fee bps + protocol fee recipient.
- For each mint, call `initialize_curve` to create curve PDAs and mint supply into the vault ATA.
- Use `buy_exact_in` and `sell_exact_in` for trades.


