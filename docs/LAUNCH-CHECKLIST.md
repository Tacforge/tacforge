# TacForge launch checklist: from audit to capped beta

TacForge is built on Tacit. It is a community project, not an official Tacit product.

**Nothing is deployed.** Every step below happens in order, and none of the deploy or mainnet-test steps happens without
The owner's explicit, separate go-ahead for that step. Claude Code never holds or reads a private key at any step.

Who does it:
- **The owner**: decisions, sign-offs, keys and accounts.
- **Claude Code**: code, scripts, docs, read-only verification.
- **Auditor**: the human audit firm or independent reviewer.
- **Tacit team**: answers about Tacit's contracts and relay.

## 0. r5: the order the owner set on 2026-12-04 (supersedes §1 where they differ)

The owner's final pre-mainnet decisions change §1:
- **No human audit before v0.** v0 ships **AI-reviewed (not a human audit)**. Steps 2–5 and 7 are replaced: the owner
  re-runs his AI audit on the flattened contracts in `audit/flattened/`, and the site links that report plus
  `docs/SECURITY.md`. A human audit is a Treasury goal (`docs/TREASURY.md`), not a gate.
- **Tacit won't be answering (§B).** The gasless and private paths stay **off** in the site and services; the services
  refuse to start with them on when `CHAIN_ID=1`, and the site forces them off on mainnet. Steps 8–10, 30, 31 and 33 are
  dropped for v0. The contracts keep those paths (unchanged), unused.
- **The deploy runbook is `docs/DEPLOY-RUNBOOK.md`.** It ends at a STOP that waits for the owner's sign-off sentence.

After the deploy, in this order, **each step stopping for the owner's approval before it starts**:

| | Step | Who | Details |
|---|---|---|---|
| a | Verify every contract on Etherscan; record the addresses in `docs/DEPLOYMENTS.md` and the site config | Claude Code | §1 steps 25–27 |
| b | **Graduation Test (GRTEST)** from the owner's dedicated test wallet | The owner runs the script; Claude Code checks | §4.2. Expected net cost about **151.45 TAC** + about 113M gas |
| c | Make the GitHub repo public | The owner | §1 steps 19–21 (the scan runs first) |
| d | Host the site (proposal: Vercel; the owner provides the account and domain), switch it to mainnet, confirm the LOCAL TEST DATA banner is gone | Claude Code, the owner's accounts | §1 steps 34–38 |
| e | Start the monitor with the owner's Discord webhook | Claude Code sets up; the owner provides the webhook | §1 steps 28, 39–40 |
| f | Start the **Refund Test (RFTEST)**; it completes after 7 days | The owner signs; Claude Code checks | §4.1 |

## 1. Steps, in order (pre-r5; see §0)

### A. Audit

| # | Step | Who | Done when |
|---|---|---|---|
| 1 | Freeze the audit commit: tag it, record the commit hash and `forge build` bytecode hashes in `AUDIT-BRIEF.md` | Claude Code | Tag pushed to the private repo |
| 2 | Choose and engage a human auditor; send them `docs/AUDIT-BRIEF.md` and repo access | The owner | Signed engagement, start date |
| 3 | Human audit of the in-scope contracts (`AUDIT-BRIEF.md` §1). The site and services are out of scope, reviewed internally (`SECURITY.md` §7) | Auditor | Report delivered |
| 4 | Fix every finding, add a regression test for each, re-run the full suite, fuzzing, invariants, coverage and Slither | Claude Code | All green; outputs saved in `docs/audit-fixes/` |
| 5 | Review the fixes | Auditor | Written sign-off on the fix commit |
| 6 | Approve the final contract commit | The owner | Written approval naming the commit hash |
| 7 | Publish the audit report and link it in the site footer (replacing "Audit report: not yet published") | Claude Code, after the owner's OK | Link live in the repo |

### B. Tacit answers (can run in parallel with A)

| # | Step | Who | Done when |
|---|---|---|---|
| 8 | Send `docs/QUESTIONS-FOR-TACIT.md` to the Tacit team, highlighting Q4 (will the hosted relay settle a TAC exit into a recipe escrow that calls *our* contracts?) and Q8 (how are relay fees handled for a new launch token sold privately?) | The owner | Sent |
| 9 | Answer Q4 and Q8 (Q1–3, Q5, Q9 and Q10 help too) | Tacit team | Written answers |
| 10 | Record the answers in `QUESTIONS-FOR-TACIT.md` and change code or copy if needed. If either answer is "no", the private flows stay off at launch; nothing else changes | Claude Code | Doc updated; the owner told what changed |

### C. Decisions before anything touches mainnet

| # | Step | Who | Done when |
|---|---|---|---|
| 11 | ~~Relayer and activator fee margin~~ **Decided (the owner, 2026-12-04):** gas + 10% (`FEE_MARGIN_BPS=1000`); a dedicated wallet keeps a 0.05 ETH gas buffer; `pnpm sweep --send` weekly sends every other TAC to the Treasury, shown as "Relayer surplus"; monitor alerts if late. Implemented and tested (OPERATIONS.md §2) | Done | — |
| 12 | Who runs the relayer, activator bot, weekly sweep and monitor; where the bot's gas-only key is kept (a secret manager, never in the repo); the bot's dedicated wallet address added to `web/src/lib/team.ts` (mainnet) so sweeps show as "Relayer surplus" | The owner decides; Claude Code adds the address | Written down; address merged |
| 13 | Add a monitor alert on the Treasury's `OwnershipTransferred` and handover events, so a change of owner pages immediately (the site already shows the owner live and warns unless it is a ≥2 threshold contract) | Claude Code | Alert unit-tested |

### D. Treasury Safe

| # | Step | Who | Done when |
|---|---|---|---|
| 14 | Choose the signers and the threshold (at least 2, ideally 3 of 5), each on a hardware wallet | The owner | List agreed with every signer |
| 15 | Deploy the Safe from Safe's own app or factory (Safe v1.4.1 was used on the fork) | The owner and the signers | Safe address known |
| 16 | Verify the Safe read-only: owners, threshold, version, no modules, no guard, no unexpected fallback handler | Claude Code | Script output saved; the site's Treasury page shows "N of M signers" with no warning |
| 17 | Publish the signers and threshold in `docs/TREASURY.md` | The owner names them; Claude Code writes it | Merged |

### E. Repo goes public

| # | Step | Who | Done when |
|---|---|---|---|
| 18 | ~~Choose a licence~~ **Decided: MIT.** Tacit's licence checked: MIT, compatible; notices kept. `LICENSE` and `NOTICE` added (2026-12-04) | Done | — |
| 19 | Add a root `README.md` (what TacForge is, "Built on Tacit", not official, where the docs are) and `SECURITY.md` at the root with a way to report vulnerabilities privately | Claude Code | Merged |
| 20 | Final pre-public scan: secrets in files and history, `.env` files, author emails (all commits already use the GitHub no-reply address), `ref/` excluded | Claude Code | Scan output clean |
| 21 | Make the repo public. Optional: ask GitHub Support to purge cached commits from before the author rewrite | The owner | Public URL works |

### F. Mainnet deploy

| # | Step | Who | Done when |
|---|---|---|---|
| 22 | Dry run `Deploy.s.sol` on a fork of the **latest** block with the real Safe as `TREASURY_OWNER`, and re-run the 8 fork tests at that block | Claude Code | Simulated transactions and gas saved for review |
| 23 | Review the simulated transactions: Safe address, Tacit addresses, no extra calls | The owner | Written OK |
| 24 | Broadcast from a hardware wallet (`--ledger`), with `TACFORGE_ALLOW_MAINNET_BROADCAST="TacForge v0 is AI-reviewed, not human-audited, and the deployer has given written go-ahead"`. The script refuses mainnet without this exact sentence, and refuses a Treasury owner that isn't a contract | **The owner runs it** | Transactions confirmed |
| 25 | Verify all contracts on Etherscan, and check the deployed runtime bytecode matches a fresh local build of the approved commit | Claude Code | Both match |
| 26 | Read-only wiring check: factory → Treasury, Tacit addresses, `MAX_LAUNCHES = 25`, `launchCount = 0`, Treasury owner = the Safe | Claude Code | Script output saved |
| 27 | Record the addresses in `docs/TREASURY.md`, `docs/OPERATIONS.md` and the site config | Claude Code | Merged |
| 28 | Start the monitor straight away, read-only, alerts to the owner (it needs no key) | Claude Code sets up; the owner provides the webhook | First alert received |

### G. Mainnet tests: RFTEST, dust-amount gasless and private, GRTEST (each authorised separately by the owner)

See §3 for what each test proves and how it stays safe.

| # | Step | Who | Done when |
|---|---|---|---|
| 29 | **Refund Test (RFTEST)**, exactly as in §4.1: create, 3 mints, no graduation, full refund after 7 days. The gasless and private dust tests (steps 30–31) use this launch during its 7 days | The owner signs; Claude Code prepares and checks | Every refund received in full |
| 30 | Gasless path: one relayed mint with a low fee cap through a private submission RPC (§3, M4) | The owner signs; relayer on with the owner's OK | Mint confirmed; fee within cap |
| 31 | Private path, only if Q4 was "yes": one private mint from a small TAC note (§3, M2) | The owner signs in Tacit's app; activator on with the owner's OK | Mint confirmed; leftover swept back |
| 32 | **Graduation Test (GRTEST)**, exactly as in §4.2: the owner mints all 1,050, graduation runs, then the owner sells back into the pool. Only after RFTEST passed | The owner signs; Claude Code writes the script and checks | All §4.2 checks pass |
| 33 | Mark each proven flow as no longer "Experimental" in the site and docs. Unproven flows stay off | Claude Code, after the owner's OK | Flags and copy updated |

### H. Site hosting and domain

| # | Step | Who | Done when |
|---|---|---|---|
| 34 | Choose a host and a domain (check the name against Tacit's branding: no "Tacit" in the domain) | The owner | Accounts created |
| 35 | Production config: mainnet addresses, our own or a paid RPC (not a free public one), experimental flags off unless proven, the audit link | Claude Code, after the owner's OK | Config reviewed |
| 36 | Add a full script Content-Security-Policy with per-request nonces (the anti-framing headers are already in place) | Claude Code | Header test passes |
| 37 | Deploy the site to a preview URL; run the page tests and axe against it; confirm the "LOCAL TEST DATA" banner is gone only because the RPC reports chain 1 | Claude Code, after the owner's OK | Tests pass on the preview |
| 38 | Point the domain, HTTPS on, then publish | The owner | Live |

### I. Monitoring live

| # | Step | Who | Done when |
|---|---|---|---|
| 39 | Monitor alerts go to a shared channel; test one alert of each severity; agree who answers critical alerts and how fast | The owner and Claude Code | Rota written in `OPERATIONS.md` |
| 40 | Health check on the monitor itself (it returns 503 when stale) watched by an outside uptime checker | Claude Code sets up; the owner owns the account | Uptime alert tested |

### J. Announcement

| # | Step | Who | Done when |
|---|---|---|---|
| 41 | Give the Tacit team a courtesy heads-up before announcing, and check they're comfortable with the "Built on Tacit" wording | The owner; Tacit team replies | Reply received, or a reasonable wait |
| 42 | Write the announcement: "Built on Tacit, not an official Tacit product", the 25-launch cap, the audit link, the risk page, the Treasury page | Claude Code drafts; the owner edits and approves | Approved text |
| 43 | Announce | The owner | Posted |
| 44 | After launch: publish every Treasury spend in `docs/TREASURY-LEDGER.md` within 7 days; review alerts weekly | The owner and Claude Code | Ongoing |

## 2. Sign-offs the owner gives in writing

1. The audited fix commit (step 6).
2. Each dust-amount test, separately (steps 29–32).
3. The mainnet broadcast (step 24), by running it from his own hardware wallet with the exact sentence above.
4. Turning on each experimental flow after its test (step 33).
5. Publishing the site (step 38) and the announcement (step 43).

## 3. What can only be verified on mainnet, and how

The fork tests use Tacit's real contracts at block 26,560,000, but some things don't exist on a fork: SP1 proofs, Tacit's
relay, real mempool behaviour, and real signers. Each is verified once, with the smallest amount that proves it.

| # | Only provable on mainnet | Why a fork isn't enough | How we verify it safely |
|---|---|---|---|
| M1 | Create, mint and refund on the deployed contracts | The fork proves the code, not the deployment | **Refund Test (RFTEST)**, §4.1 |
| M2 | A private mint: an SP1-proved TAC exit settled by Tacit's relay into our recipe escrow, then activated | There are no real proofs or relay on a fork (the escrow was funded directly in tests) | Only after Tacit answers Q4. One mint on RFTEST at 1 TAC, from a note holding just mint + fee + tip. Before it, confirm in Tacit's docs what happens to escrowed TAC if activation never happens (the library exposes a `reclaimExit` call; its rules must be read, not assumed). Short recipe deadline |
| M3 | Relay fees for a private sell of a new token after graduation (Q8) | Needs a graduated mainnet launch and the live relay | Only after Tacit answers Q8 and a real launch graduates: one private sell of 20,000 tokens. Until then private sells stay off |
| M4 | The gasless relayer under real mempool and gas conditions (front-running, quotes, private submission) | Anvil has no public mempool | One relayed mint on RFTEST, with the signer's fee cap set to the quote, sent through a private RPC (e.g. Flashbots Protect). Check the fee charged is within the cap and the relayer never sends twice |
| M5 | Graduation on mainnet: real gas, the bounty, the pool opening at the mint price, selling into the new pool | Needs 1,050 real mints | Rehearsed in full on a fork of the latest block first, then **Graduation Test (GRTEST)**, §4.2 |
| M6 | The Treasury Safe's real signing | Signers' hardware wallets exist only in reality | One tiny Treasury spend (1 TAC to a published recipient, such as the hosting bill's payer), signed by the threshold number of signers and published in the ledger. Proves the Safe can spend before it holds much |
| M7 | Deployed bytecode is the audited code | Needs the real deployment | Etherscan verification plus a byte-for-byte runtime comparison with a local build of the approved commit (step 25) |
| M8 | The site reads mainnet correctly | Needs the real addresses | On the preview URL: every rug-check value and Treasury number compared with direct Etherscan reads; the reserved-name parity test re-run against the mainnet factory by `eth_call` (read-only, no gas) |
| M9 | Tacit retiring its pool (`createNextGen`) | Only Tacit can trigger it; simulated on the fork with a storage write | Can't be tested. The monitor pages on `successor()` being set; the site then opens refunds for ungraduated launches. Graduated liquidity would be frozen (disclosed) |

## 4. The two mainnet test launches

Both run after the deploy, each authorised separately by the owner (r5 order: GRTEST first, step b; RFTEST last, step f). Both are labelled on the site "Test launch, run by
the TacForge team" and hidden on the board by default (`web/src/lib/team.ts`). Each mint address is added to that
list, and the site redeployed, **straight after the launch is created**, before anything else. They use 2 of the 25 v0
slots.

Prices are in TAC. Gas uses the Phase 2 fork gas report (createLaunch 2.58M, mint ~83k, graduating mint ~464k,
refund ~72–100k); figures marked "about" are estimates to be replaced by the fork rehearsal's numbers.

### 4.1 Refund Test (RFTEST)

Name "Refund Test", ticker RFTEST. Fixed price 0.25 TAC plus 0.0025 TAC fee per 10,000-token mint (r6). The owner's own wallet, signed on his hardware wallet.

| # | Step | Who | Expect |
|---|---|---|---|
| 1 | Rehearse every step below on a fork of the latest block | Claude Code | All pass; gas recorded |
| 2 | Approve exactly 20 TAC to the factory; `createLaunch("Refund Test", "RFTEST", "")` | The owner | `LaunchCreated`; 20 TAC to the Treasury |
| 3 | Add the mint address to `team.ts` (mainnet); redeploy the site | Claude Code | Tagged and hidden on the board |
| 4 | Read-only check of the launch: rug check "4/4 pass · liquidity locks at graduation", Treasury, token supply, deadline = creation + 7 days | Claude Code | All as expected |
| 5 | Approve exactly 0.7575 TAC to the mint contract; mint 3 times to the owner's address (one transaction each) | The owner | 30,000 RFTEST; escrow 0.7575 TAC |
| 6 | (r5: no gasless or private dust mints; those paths stay off) | — | — |
| 7 | Wait for the deadline. Do nothing that could graduate it (it can't: 1,050 mints are needed) | — | Status "Deadline passed" |
| 8 | `openRefunds()`, then approve the tokens and `refund(30,000 RFTEST)` | The owner | Exactly 0.7575 TAC back (0.2525 per mint: price and fee) |
| 9 | Read-only: escrow covers any remaining holders (the dust-test mints refund the same way) | Claude Code | Monitor shows no critical alert |

**Cost:** 20 TAC launch fee (goes to the community Treasury, not lost) plus about 3.1M gas: about 0.0003 ETH at
0.11 gwei, 0.003 ETH at 1 gwei, 0.008 ETH at 2.5 gwei. The 0.7575 TAC minted comes back in full.

### 4.2 Graduation Test (GRTEST)

Name "Graduation Test", ticker GRTEST, fixed price 0.25 TAC + 0.0025 TAC fee per 10,000-token mint; 1,050 mints (r6). Runs **before** RFTEST (step b).

**Wallet.** 1,050 mints are 1,050 separate transactions (G8 allows one mint per launch per transaction), too many to
confirm one by one on a hardware wallet. Recommendation: a **dedicated test wallet** that only the owner holds (an
encrypted Foundry keystore, `cast wallet import`), funded with exactly what the test needs: 286 TAC and the gas below.
Claude Code writes the script; the owner runs it with `--account`; the script never reads a key. Whatever is left is sent
back to the owner's main wallet at the end.

| # | Step | Who | Expect |
|---|---|---|---|
| 1 | Rehearse the whole script on a fork of the latest block: create, 1,050 mints, graduation, both sells | Claude Code | All §4.2 checks pass; gas measured |
| 2 | Fund the test wallet: 286 TAC (20 launch fee + 1,050 × 0.2525 = 265.125, so 285.125, rounded up) and ETH for gas | The owner | Balances match |
| 3 | Approve exactly 20 TAC to the factory; `createLaunch("Graduation Test", "GRTEST", "")` | The owner (script) | 20 TAC to the Treasury |
| 4 | Add the mint address to `team.ts` (mainnet); redeploy the site | Claude Code | Tagged and hidden |
| 5 | Approve exactly 265.125 TAC to the mint contract; send the 1,050 mints, one per transaction, at a quiet time so they finish within hours | The owner (script) | 1,049 normal mints, then the 1,050th graduates |
| 6 | If someone else mints GRTEST meanwhile, the script stops at 1,050 total, not 1,050 of the owner's own. The test still holds; the outside minter is protected like anyone else | Script | No reverts from over-minting |
| 7 | Graduation checks, read-only: `Graduated` event; pool reserves **262.5 TAC** and 10,500,000 GRTEST (exactly the mint price); LP shares 5,249,999,999,000 held by the mint contract; the Treasury received **nothing** at graduation (only the 20 TAC launch fee earlier); the 2.625 TAC bounty went to the sender of the 1,050th mint | Claude Code | All match |
| 8 | Sell 10,000 GRTEST into the pool with the site's swap panel (checks the site's slippage floor) | The owner | About 0.249 TAC out |
| 9 | Sell the remaining 10,490,000 GRTEST through the same public AMM | The owner (script) | About 130.80 TAC out (both sells together about 131.05 TAC) |
| 10 | Read-only: locked LP unchanged; no one can remove it; monitor shows no critical alert | Claude Code | All hold |
| 11 | Send the test wallet's leftover TAC and ETH back to the owner's main wallet | The owner | Test wallet empty |

**Expected TAC, if the owner makes all 1,050 mints and sells everything:**

| | TAC |
|---|---|
| Launch fee (to the Treasury) | −20.00 |
| 1,050 mints at 0.2525 | −265.125 |
| Graduation bounty (all mint fees, to the 1,050th mint's sender) | +2.625 |
| Selling 10,500,000 GRTEST into a pool of 262.5 TAC / 10,500,000 GRTEST at 0.3%: 262.5 × 0.997 / 1.997 | +131.05 |
| **Net cost** | **about 151.45 TAC** |

Where it goes: 20 TAC to the community Treasury (the launch fee; no mint fees go there) and about 131.45 TAC that
stays in the GRTEST pool, locked for good with the liquidity, as G6 requires. None of it goes to the team.

**Gas (r6):** at most about **116M** in total: createLaunch 2.6M, 1,049 mints × ~106.6k (85,044 measured on the fork,
plus each transaction's 21,000 base cost) = 111.8M, the graduating mint ~0.48M, approvals and two sells ~0.5M. Repeat
mints from the same wallet should cost less (its token balance is no longer zero), so this is an upper bound; the fork
rehearsal (step 1) measures it. **About 0.013 ETH at 0.11 gwei, 0.051 ETH at 0.44 gwei, 0.116 ETH at 1 gwei, 0.29 ETH at
2.5 gwei.** Run it when gas is low. The earlier 47M estimate left out the 21k base cost per transaction. The 2.625 TAC
bounty covers the graduating mint's extra gas (400,293) up to about 6.0 gwei.