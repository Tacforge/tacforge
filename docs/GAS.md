# TacForge gas under both rule sets (r10, 2026-12-05)

Whole-transaction gas from real receipts. **Today's rules:** a local anvil fork of Ethereum mainnet (Foundry 1.5.1,
fork of block ~26,565,300), r10 contracts deployed by `contracts/script/Deploy.s.sol`, every action sent as a real
transaction by `web/scripts/gas/measure-fork.ts` (raw: `docs/r10/gas-mainnet-fork.json`). **Glamsterdam rules:** the
same contracts on Sepolia, where Glamsterdam has been active since 2026-10-06 (raw: `docs/sepolia/r10/lifecycle.json`,
`docs/sepolia/r10/tacforge-r10-deploy-broadcast.json`). Nothing was sent to mainnet.

## 1. Glamsterdam status (checked 2026-12-05)

- **Sepolia:** active since 2026-10-06 13:53:36 UTC.
- **Hoodi:** scheduled for 2026-12-15 19:12:24 UTC. It was postponed on Oct 22 and rescheduled on Dec 1 with no
  protocol changes ([EF blog, 2026-12-01](https://blog.ethereum.org/2026/12/01/glamsterdam-hoodi-reschedule)).
- **Mainnet: not scheduled.** The EF says "the mainnet activation date has not yet been decided". Chainstack lists a
  target of 2027-01-26, marked not final ([Chainstack](https://docs.chainstack.com/docs/ethereum-glamsterdam-upgrade)).
- The relevant change is EIP-8037 ([eips.ethereum.org/EIPS/eip-8037](https://eips.ethereum.org/EIPS/eip-8037), Last Call):
  creating state (new accounts, storage slots, code) is charged much more. The 16,777,216 per-transaction cap
  (EIP-7825) limits execution gas; state gas is limited by the transaction's own gas limit.

**Correction to r9:** docs/SEPOLIA-RESULTS.md §5 said a 19.5M-gas `createLaunch` "does not fit mainnet's cap". That
was wrong. The cap applies to execution gas only, so it would have fit. It was still 7× more expensive, which is why r10
moved to clones.

## 2. Measurements

| Action | Today's rules (mainnet fork) | Glamsterdam (Sepolia) |
|---|---|---|
| Deploy: Treasury | 323,089 | 2,063,405 (r9 deploy, code unchanged) |
| Deploy: TacForgeMint implementation | 2,260,584 | **15,927,556** (largest; cap 16,777,216) |
| Deploy: TacForgeToken implementation | 835,924 | 5,735,594 |
| Deploy: TacForgeFactory | 1,622,279 | 11,069,515 |
| Deploy: TacForgeActivator | 563,973 | 3,845,883 (r9 deploy, code unchanged) |
| **Deploy, all 5 transactions** | **5,605,849** | **38,641,953**, every transaction under 16.8M |
| Create a launch | 522,550 (the factory's first; later 439,408) | 2,179,195 (r9 code: 19,580,541) |
| A mint: a wallet's first in a launch | 153,823 | 528,492 |
| A mint: repeat (typical) | 82,635 | 126,812 (1,044 of 1,049 mints) |
| **Graduating mint (1,050th), sent with the wallet's own estimate** | 484,429, graduated | **1,668,992, graduated** (estimate 2,812,006) |
| Graduating mint while the AMM reverts (graduation pending) | 205,422 | not run: Tacit's AMM can't be broken on Sepolia |
| retryGraduation (succeeds, pays the bounty) | 432,674 | **≈ 1.57M, estimate**: graduation's extra gas (1,542,180) + 21,000 base + ~10k, the same overhead as on the fork. Anvil can't run Glamsterdam ("unimplemented Amsterdam") |
| Refund: the first (opens refunds) | 94,810 | 201,093 |
| Refund: a later one | 61,656 | 92,612 |
| Buy (10 TAC, `swapPublic`) | 149,517 | 288,935 |
| Sell 100% | 144,079 | 186,545 |

The mint implementation is the only deploy close to the cap (about 5% headroom). Adding code to `TacForgeMint` could
push it over under Glamsterdam, so rerun this measurement after any contract change.

## 3. The graduation floor (r10 change)

`GRADUATION_MIN_GAS` went from 700,000 to **2,500,000**. Under Glamsterdam a graduation needs about 1.5M gas, more
than the old floor. A wallet's estimate could then settle on a limit where the mint succeeded but the graduation inside
it ran out of gas. That isn't harmful (G16: anyone can retry), but the 1,050th minter would miss the bounty. Now any
estimate that succeeds leaves at least 2.5M for the attempt, so the minter's own transaction graduates. Shown under both
rule sets above (the fork and Sepolia runs sent the last mint with exactly the node's estimate). Cost: nothing extra.
Only gas used is paid; the wallet just sets a higher limit.

## 4. What gas price the 2.625 TAC bounty covers

Price: 1 TAC = 0.00076084 ETH (Tacit's TAC/cETH pool, `TacitPublicAmm.quoteSwap`, 1 TAC in, 0.30% pool, mainnet
2026-12-05), so the bounty = **0.0019972 ETH**. "Extra gas" = the graduating mint minus the same wallet's ordinary mint.

| | Today's rules | Glamsterdam |
|---|---|---|
| Graduation's extra gas | 330,606 (484,429 − 153,823) | 1,542,180 (1,668,992 − 126,812) |
| Bounty covers the extra gas up to | **6.04 gwei** | **1.30 gwei** |
| Bounty covers the whole graduating mint up to | 4.12 gwei | 1.20 gwei |

Mainnet's gas price was 1.25–1.90 gwei during this session; the 30-day median was 0.11 gwei and the 95th percentile
0.85 (SPEC §2.4). Under today's rules the bounty covers about 55× the median. Under Glamsterdam about 12× the median,
but **a spike above about 1.3 gwei makes the last mint cost more than the bounty**. A launch still can't get stuck:
if nobody sends the 1,050th mint, the 7-day deadline refunds everyone. This only changes when the last mint is worth
racing for. If Glamsterdam reaches mainnet, the bounty can't be changed in deployed contracts (no admin). A v1 could
size it differently.
