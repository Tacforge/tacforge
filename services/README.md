# TacForge services

The off-chain helpers for TacForge, which is built on Tacit (a community project, not official Tacit):

- **relayer:** relays signed launches, mints and refunds for people with TAC but no ETH.
- **activator:** runs private-path exit recipes through Tacit's router and collects the tip.
- **monitor:** watches launches, Tacit's pool, the Treasury and the bot wallets, and sends alerts.

The relayer and activator are **experimental and off by default** (`EXPERIMENTAL_GASLESS=0`, `EXPERIMENTAL_PRIVATE=0`).
The runbook is `../docs/OPERATIONS.md`.

```sh
pnpm install
pnpm abis               # after `forge build` in ../contracts: copies the contract ABIs
pnpm typecheck
pnpm test               # unit tests
pnpm test:integration   # end to end on local Anvil forks of mainnet (needs anvil + forge; no keys, no real network writes)
```
