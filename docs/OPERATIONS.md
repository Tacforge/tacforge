# TacForge operations (Phases 3–5)

TacForge is built on Tacit. It is a community project, not an official Tacit product.

> **Nothing here has been deployed to mainnet.** r5 (2026-12-04): v0 goes to mainnet **AI-reviewed, not human-audited**,
> only after the owner's sign-off sentence; the step-by-step is `docs/DEPLOY-RUNBOOK.md`. The gasless relayer and the
> private-path activator stay **switched off** on mainnet: Tacit hasn't confirmed Q4/Q8, and the services refuse to
> start with `EXPERIMENTAL_GASLESS` or `EXPERIMENTAL_PRIVATE` on when `CHAIN_ID=1`.

## 1. Deploying the contracts

`contracts/script/Deploy.s.sol` deploys `Treasury`, `TacForgeFactory` and `TacForgeActivator`, wired to Tacit's
mainnet contracts (the addresses are constants in the script).

**Its safety rules:**
- It reads no private keys. The signer is chosen on the command line, with `--account` (an encrypted keystore) or
  `--ledger`.
- On chain id 1, it refuses to broadcast unless `TACFORGE_ALLOW_MAINNET_BROADCAST` is set to an exact sentence
  `TacForge v0 is AI-reviewed, not human-audited, and the deployer has given written go-ahead`. Simulations always run.
- The Treasury owner must be a contract (the multisig). On chain id 1 a plain address is always refused.
- After deploying, it checks that every address is wired as the spec says and that the factory is empty.

**Dry run against mainnet state.** This sends nothing; it simulates on a fork:

```sh
cd contracts
TREASURY_OWNER=0x<multisig> forge script script/Deploy.s.sol --fork-url $MAINNET_RPC_URL
```

It needs 5,605,849 gas in total under today's rules (r10, five transactions on a mainnet fork): about 0.0006 ETH at the
0.11 gwei median, 0.014 ETH at 2.5 gwei, 0.04 ETH at 7 gwei. Under Glamsterdam pricing it would be 38.6M (docs/GAS.md).

**Tested:**
- `test/fork/DeployFork.t.sol`: the dry run plus a real launch and mint, at pinned block 26,560,000, and the guard logic.
- `services/test/integration/e2e.test.ts`: a real `--broadcast` to a local chain-id-1 Anvil node is refused, and a
  broadcast to a local chain-id-31337 node succeeds.

**Mainnet steps:** `docs/DEPLOY-RUNBOOK.md` (deployer keystore, fork dry run, cost, STOP for the owner's sign-off, then the
post-deploy order a–f, each with its own stop). Addresses go in `docs/DEPLOYMENTS.md`.

## 2. Services (`services/`)

These are TypeScript (Node 22+), using viem, hono and zod. Configuration is described in `services/.env.example`.
Copy it to `.env`; that file is git-ignored, and a pre-commit hook refuses any `.env` file.

| Service | Command | Needs a key? | What it does |
|---|---|---|---|
| Relayer | `pnpm relayer` | Yes: `BOT_PRIVATE_KEY`, which only pays gas | HTTP API that relays `createLaunchBySig`, `mintBySig` and `refundBySig` for users with no ETH, and charges a TAC fee |
| Activator bot | `pnpm activator` | Yes: the same kind of gas-only key | Accepts private-path exit recipes, waits for Tacit's relay to fund the escrow, then runs `TacForgeActivator.activate` and collects the TAC tip |
| Monitor | `pnpm monitor` | No (read-only) | Watches every launch, Tacit's pool, the Treasury and the bot wallets, and sends alerts |

### Relayer API
- `GET /health` returns `{ ok, experimental: true, enabled, queue }`.
- `GET /v1/quote?action=mint|mintGraduating|refund|launch` returns a suggested `maxRelayerFee` to sign.
- `POST /v1/mint`, `POST /v1/refund` and `POST /v1/launch` take the signed authorisation (decimal strings for integers),
  plus an optional EIP-2612 `permit`.

Before spending any gas, the relayer checks:
1. The experimental switch is on.
2. The deadline is at least 60 seconds away.
3. The launch was made by our factory.
4. The signature recovers to the signer.
5. The nonce is unused, and the same authorisation isn't already in flight.
6. Gas is below `MAX_GAS_PRICE_GWEI`.
7. The real fee (gas plus a `FEE_MARGIN_BPS` margin, default 10%, priced in TAC from Tacit's TAC/ETH pool, less the graduation
   bounty on the 525th mint) is within the signed cap.
8. A full simulation passes.

Transactions go out one at a time. Each IP may make 30 requests a minute, and request bodies are capped at 16 KB.

Measured on a local mainnet fork at about 2.5 gwei:

| Action | Gas | Fee |
|---|---|---|
| Relayed launch with permit | 2.83M | 7.65 TAC |
| Relayed first mint with permit | 236k | 0.64 TAC |

At mainnet's 30-day median of 0.11 gwei, those fees are about 0.34 TAC and 0.03 TAC.

### Activator bot API
- `POST /v1/exits` takes `{recipe}` and returns `{ escrow, promisedTip }`. The user's dapp then settles their private TAC
  exit into `escrow` through Tacit's relay.
- `GET /v1/exits/:escrow` returns `waiting`, `sent`, `done` or `dropped`.

It only accepts recipes that:
- exit TAC;
- call `mint(to)` on factory launches (approving TAC);
- call `creditTip` on our activator (pushing TAC), with a non-zero tip;
- send no ETH;
- have at least 2 minutes before their deadline.

It sends only when the escrow is funded, a simulation passes, and the tip covers the gas cost at the current price.
Pending recipes survive restarts if `STATE_FILE` is set.

### Surplus sweep (weekly)

The relayer and activator bot run from one **dedicated** wallet, used for nothing else. It is paid in TAC and pays gas
in ETH, and it keeps only an ETH gas buffer. Everything above that goes to the community Treasury, so "0% to the team"
stays true.

- **Gas buffer: 0.05 ETH** (`GAS_BUFFER_ETH`). That is about 20M gas: around 85 relayed mints with permit at 2.5 gwei,
  or around 1,900 at the 30-day median of 0.11 gwei, which is more than a week of beta traffic. The monitor warns
  below 0.02 ETH (`MIN_BOT_ETH`) and above 0.1 ETH (`MAX_BOT_ETH`).
- **Every week**, run `pnpm sweep --send` (for example from cron, Mondays 12:00 UTC, with the same secret-managed key
  as the relayer). `pnpm sweep` on its own is a dry run and prints the plan.
- **What it does:**
  1. it refuses to run unless the destination is the factory's own immutable Treasury (read from the chain);
  2. if the wallet is below the buffer, it swaps just enough TAC into ETH through Tacit's public AMM (exact
     approval, 1% slippage floor), plus 3% for the pool fee and price impact;
  3. it sends every other TAC to the Treasury, if at least `SWEEP_MIN_TAC` (1 TAC).
- If the week's fees didn't cover the gas, the sweep says so and sends nothing; top up the buffer and review the margin.
- Each sweep appears on the site's Treasury page as **"Relayer surplus"**, recognised by the wallet's address in
  `web/src/lib/team.ts`. Add the mainnet wallet there before the relayer starts.
- Tested: `test/unit/sweep.test.ts` and a real sweep through Tacit's AMM on a local mainnet fork
  (`test/integration/e2e.test.ts`).

### Key handling
- `BOT_PRIVATE_KEY` is read once into a closure. It isn't part of the config object, so it can't be logged or dumped.
- The logger also redacts any 32-byte hex value except under keys named `…Hash`, `…Id` or `…Digest`.
- Keep the bot wallet's ETH small (the monitor warns below `MIN_BOT_ETH`), and inject the key from a secret manager.
- `SUBMIT_RPC_URL` (for example Flashbots Protect) sends bot transactions privately, so signed payloads can't be
  front-run (`docs/SECURITY.md` §5, L-3).

## 3. Monitoring and alerts

The monitor polls every `POLL_SECONDS` and sends each alert to the log and, if set, to `ALERT_WEBHOOK_URL` (Discord-style
`content`). An alert repeats at most every 6 hours, except critical ones, which repeat every 10 minutes while they last.
`GET /health` returns 503 if no pass has succeeded for 4 intervals.

| Alert | Severity | Meaning | What to do |
|---|---|---|---|
| Tacit's ConfidentialPool retired | Critical | `successor()` is set | Put a site banner up. Ungraduated launches are now refundable; tell holders. Graduated liquidity is frozen in v0 (`docs/V1-IDEAS.md`) |
| Escrow short of refunds (G4) | Critical | A launch holds less TAC than it owes its holders | Should be impossible. Pause the UI for that launch and investigate immediately |
| More than 1,050 mints (G4) | Critical | Should be impossible | Same as above |
| Locked liquidity missing (G6) | Critical | The pool has fewer total shares than the launch's locked LP | Should be impossible. Investigate, and ask Tacit about pool admin actions |
| Launch failed; refunds open | Warning | The deadline passed or the pool retired | Make sure the site shows the refund button |
| Deadline passed without graduating | Warning | Refunds can be opened by anyone | Prompt holders on the site |
| Bot wallet low on ETH | Warning | Below `MIN_BOT_ETH` | Top it up with a small amount |
| Monitor can't read the chain | Warning | 5 failed passes in a row | Check the RPC |
| Launch graduated / deadline within 24 h | Info | Lifecycle event | None |
| New launch (N of 25) | Info | Every launch, with its creator | Glance at the name; the site already warns about lookalikes |
| Only N launch slots left / all slots used | Warning | 5 or fewer of the 25 v0 slots left | Plan the announcement; no action possible on-chain |
| One creator holds several slots / burst of launches | Warning | 3+ launches from one creator, or 3+ within an hour (I-5 slot squatting) | Review them before the announcement. They can't be removed (no admin powers); say so publicly if needed |
| **GraduationPending** (G16) | Warning, to Discord | A launch sold out but its pool creation reverted: `soldOutAt > 0`, not graduated, not refunding | Funds are safe in escrow. Find the cause (Tacit AMM paused? pool retired?). Once fixed, anyone (including the team, from any wallet) can call `retryGraduation()`; the caller gets the bounty. If it isn't graduated 7 days after selling out, refunds open by themselves: tell holders on the site and socials |
| Graduation bounty below gas cost | Info | 5 or fewer mints left and gas above ~6.0 gwei (2.625 TAC bounty vs ~400k extra gas) | The mint page shows its warning |
| Treasury spent funds | Info | A `Withdrawn` event | Publish it in `docs/TREASURY-LEDGER.md` within 7 days |
| Surplus sweep overdue | Warning | The bot holds 1+ TAC in fees and hasn't swept to the Treasury in over 8 days | Run `pnpm sweep --send` |
| Bot wallet holds more ETH than its buffer | Warning | Above `MAX_BOT_ETH` (0.1) | Move the excess to the Treasury and record it |
| Relayer surplus swept | Info | A TAC transfer from the bot wallet to the Treasury | None: the site lists it automatically |

## 4. Tests

```sh
cd contracts && forge test        # 170 tests: unit, fuzz (1,000 runs), invariants (1,000 × 256), adversarial, 10 fork
cd services && pnpm test          # 57 unit tests
cd services && pnpm test:integration   # 7 end-to-end steps on local Anvil forks, including a real sweep (needs anvil + forge)
```

Outputs from the latest run (r5) are in `docs/r5/`; the site's are in `docs/phase5/web-tests.txt`.
