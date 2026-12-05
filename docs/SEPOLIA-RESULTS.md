# TacForge public testnet demo: results (Sepolia)

TacForge is built on Tacit. It is a community project, not an official Tacit product.

**Testnet only. Tokens have no value.** tTAC is a test stand-in for TAC. No mainnet contract was deployed and no wallet
holding real funds was used. Setup and addresses: [docs/SEPOLIA.md](SEPOLIA.md). Every transaction, with links:
[docs/sepolia/ALL-TRANSACTIONS.md](sepolia/ALL-TRANSACTIONS.md) (1,244 transactions, from Sepolia Etherscan's record).

Run on 2026-12-05 with throwaway wallets: a deployer, five minters and a trader. Everything was sent by
`web/scripts/sepolia/lifecycle.ts`, which builds every launch, mint, swap and refund with **the site's own transaction
code** (`web/src/lib/tx.ts`, `web/src/lib/quote.ts`). Total cost of the lifecycle: about 0.0003 Sepolia ETH.

E = https://sepolia.etherscan.io

## 1. "Testnet demo" launch: 1,050 mints and automatic graduation (mainnet code)

Launch [`0xE61896A81E7af6c5Ad13b48dC64761E3319379e4`](https://sepolia.etherscan.io/address/0xE61896A81E7af6c5Ad13b48dC64761E3319379e4),
token TDEMO [`0x2Ec74B1E716d200d97BdA4B84401822e1E1b4807`](https://sepolia.etherscan.io/address/0x2Ec74B1E716d200d97BdA4B84401822e1E1b4807),
made by the unchanged mainnet factory (`MINT_DURATION` reads 604,800 s = 7 days).

| Step | Result | Transaction |
|---|---|---|
| Create the launch (20 tTAC fee to the Treasury) | ok, 19,580,541 gas | [0x5a6a295b…](https://sepolia.etherscan.io/tx/0x5a6a295bb85bb7298f284eb250e89292d8be2b7f270c4d988f8fe0095dd92727) |
| First mint | ok | [0xc844a258…](https://sepolia.etherscan.io/tx/0xc844a25861b98bc6df9104bdcf4fe045b070bbe9cc24726fbfd433db075f8250) |
| Mints 2–1,049, across five wallets | all minted; typical mint 118,308 gas (a wallet's first: up to 519,988) | listed in ALL-TRANSACTIONS.md |
| **Mint 1,050: graduates in the same transaction** | ok, 1,949,956 gas; events `Minted`, `GraduationBountyPaid`, `Graduated` | [0xc6416c06…](https://sepolia.etherscan.io/tx/0xc6416c06f93737bdaf2523468c5c5a6a065b685594007f71ea37e4d01ff1ddfc) |

Checked on chain right after the last mint:

| Graduation check | Read from chain |
|---|---|
| Pool created | Tacit pool for TDEMO/tTAC at 0.30%: **262.5 tTAC and 10,500,000 tokens**, exactly the mint price |
| LP locked | **5,249,999,999,000 LP shares** credited to the launch contract, which has no function to withdraw them; Tacit itself locks the other 1,000 (minimum liquidity) |
| Transfers open | token `unlocked() = true` |
| Bounty paid | **2.625 tTAC** (all 1,050 mint fees) to minter-5, the wallet that sent the graduating mint |

## 2. A buy and a 100% sell through the site's trade code

| Step | Result | Transaction |
|---|---|---|
| Approve 10 tTAC to Tacit's AMM | ok | [0x78f13b68…](https://sepolia.etherscan.io/tx/0x78f13b68cab3ea1b75d67009bce3d50c7b77d4ae503cedb88be9a80f744bc669) |
| **Buy** with 10 tTAC (`swapPublic`, 2% slippage) | ok: 384,207.43568099 tokens. The site's quote and Tacit's `quoteSwap` agreed to the last digit | [0x45fdef47…](https://sepolia.etherscan.io/tx/0x45fdef47a121d5ffbf3abf070630f1ef81247cb906c3e2aed8f9e7c9aa1063c4) |
| Approve the tokens | ok | [0x7a0b375b…](https://sepolia.etherscan.io/tx/0x7a0b375bd0175b5c77a49e819992053d11ff5f4139ea572fce4331eb3fa68cc9) |
| **Sell 100%** (the site's 100% preset) | ok: token balance afterwards **0** | [0x420fbad8…](https://sepolia.etherscan.io/tx/0x420fbad8adad231d5407635f2ef622cde43451c684f054ca86e89ea2b767f833) |

Round trip: 10 tTAC in, 9.942 tTAC back; the 0.058 tTAC difference is the pool's 0.3% fee, twice.

## 3. Refunds: a launch left to expire (TESTNET ONLY: 30-minute window, not mainnet code)

Launch [`0x7EC78CEEc5275681b29F8fc5ECcE6a3B5a356A5E`](https://sepolia.etherscan.io/address/0x7EC78CEEc5275681b29F8fc5ECcE6a3B5a356A5E)
("Refund demo (30-min testnet)", RDEMO), made by the **testnet-only factory** whose mint window is 30 minutes instead
of 7 days (`MINT_DURATION` reads 1,800 s). Sepolia's clock can't be fast-forwarded; see docs/SEPOLIA.md §3 for how
this copy differs from the mainnet code (only that constant, names, imports and a Sepolia-only guard).

| Step | Result | Transaction |
|---|---|---|
| Create (30-minute window) | ok | [0x98b04a85…](https://sepolia.etherscan.io/tx/0x98b04a8512fa3678f934841594728e1bc6f1a93804fd7b96563949e332df0220) |
| 3 mints, one each from minters 1–3 (0.2525 tTAC each) | ok | [0xabccde8a…](https://sepolia.etherscan.io/tx/0xabccde8a9dd08d54172b660324fa08e7a3453ada8c89936db17892b7c9a18ea2), [0x6628be8d…](https://sepolia.etherscan.io/tx/0x6628be8d911b93fa44c6c0696f892ddce3aac6a196fde51e1c1bcf02bd4dcd80), [0x32736224…](https://sepolia.etherscan.io/tx/0x327362249617bcd68c26a995a1c0fc156cd59bab3f204826134d10f9f1fb196c) |
| Deadline passes (16:14:36 UTC) without a sell-out | | |
| Refund 1: opens refunds and returns 10,000 tokens | **0.2525 tTAC back: price and fee in full** | [0xdc3aaf9c…](https://sepolia.etherscan.io/tx/0xdc3aaf9cfc578d40c5fded601b31b86e7b492279b9a802a5c66d610e16ebbe38) |
| Refund 2 | 0.2525 tTAC back | [0x2bb8f790…](https://sepolia.etherscan.io/tx/0x2bb8f7902c3acd3d0444fe9be56feb17dcd5151350b84a578510334a1a06a68a) |
| Refund 3 | 0.2525 tTAC back | [0xa40038d2…](https://sepolia.etherscan.io/tx/0xa40038d2477aa9cf402339e3fae46afe782ea35585e99d05cb74104f0ad3130f) |

Afterwards the launch holds **0 tTAC** and `refunding() = true`. The Treasury holds 40 tTAC: the two 20 tTAC launch
fees, which are not refundable.

## 4. What went wrong along the way (all harmless, all on chain)

131 of the 1,244 transactions failed. Each reverted cleanly, so nothing changed, and together they cost under
0.0002 Sepolia ETH. None came from TacForge's contracts misbehaving:

- **1, tTAC's first deploy** ran out of gas: Foundry underestimates Sepolia's new state pricing (docs/SEPOLIA.md).
- **35 mints** in the first attempt ran out of gas: the script's fixed 400,000 limit was below what a wallet's *first*
  mint costs under the same pricing (up to ~520,000). Raised to 1,500,000; only gas used is paid.
- **95 mints** from minter-1 failed with an insufficient allowance: the script approved each wallet for 211 mints but
  queued minter-1 first in every round, so it ran past its approval. Fixed so the script never queues more mints than
  a wallet has approved and stops if a round makes no progress.
- Five 0-ETH self-transfers from minter-2 fill nonces left by the aborted first attempt.

## 5. Gas: what this means for mainnet

Sepolia now runs an Ethereum upgrade that charges far more for creating state. Measured here:

| | Sepolia (new pricing), whole transaction | Today's pricing (Foundry test suite, call gas without the 21,000 base) |
|---|---|---|
| Deploy TacForgeFactory | 34,064,529 | part of 7,380,591 for all three contracts (mainnet-fork dry run) |
| **Create a launch** | **19,516,418–19,580,541** | about 2.74M |
| A mint (a wallet's first / later) | up to 519,988 / 118,308 | about 51,000–68,000 |
| Graduating mint | 1,949,956 | up to about 699,000 |
| A plain ETH transfer to a new address | 204,600 | 21,000 (+ 25,000 for a new account) |

- **Graduation still fits.** It fired inside the 1,050th mint with about 1.95M gas in total, well under any block or
  transaction limit. A wallet must still send that mint with a high enough gas limit (this run used 60M; unused gas
  isn't charged), because an estimate can settle on a limit where the mint succeeds and the graduation inside it
  doesn't (G16 then lets anyone retry). Mainnet wallets estimate the same way, so this matters there too.
- **Correction (r10):** this section first said creating a launch "does not fit mainnet's 16,777,216-gas per-transaction
  cap". That was wrong. Under EIP-8037 the cap limits execution gas only; state gas is limited by the transaction's own
  gas limit, so 19.5M would have fit. It was still 7× the cost, so r10 rebuilt the factory around clones: creating a
  launch now costs 2,179,195 gas on Sepolia (§7, docs/GAS.md).

## 6. Post for X

> TacForge, a fair-launch pad built on Tacit, runs on Sepolia (testnet, no value): 1,050 mints sold out, the last one opened the pool by itself with LP locked. Buy, full sell, and a second launch refunded in full. Every tx public. Community project.

(247 characters; a link adds 23. "Community project" is short for the footer line: not an official Tacit product.)

## 7. r10 rerun: the clone-based contracts (2026-12-05)

Same lifecycle and the same site transaction code, against the **r10 contracts** (each launch is two EIP-1167 clones,
docs/SPEC.md §4). Log: `docs/sepolia/r10/lifecycle.json` (1,080+ transactions, none reverted).

| Contract | Address | Deploy gas |
|---|---|---|
| TacForgeMint implementation (locked) | [`0x1d2b65Fd714B1492Af81edDCEDd36AcB05680e6B`](https://sepolia.etherscan.io/address/0x1d2b65Fd714B1492Af81edDCEDd36AcB05680e6B) | 15,927,556 |
| TacForgeToken implementation (locked) | [`0xAFFa4310E4AF777B07290B03264dBADBe4DCFD7a`](https://sepolia.etherscan.io/address/0xAFFa4310E4AF777B07290B03264dBADBe4DCFD7a) | 5,735,594 |
| TacForgeFactory | [`0x7Fe502B49dE82C70f45c6A43D1b23FB7D351d955`](https://sepolia.etherscan.io/address/0x7Fe502B49dE82C70f45c6A43D1b23FB7D351d955) | 11,069,515 |
| Short-window factory (TESTNET ONLY) + its two implementations | [`0x42980380e1FaCc8348E138Aa103e81B5C8079fF8`](https://sepolia.etherscan.io/address/0x42980380e1FaCc8348E138Aa103e81B5C8079fF8) | 11,070,188 |

Every deploy transaction is under 16,777,216 gas. The Treasury (2-of-3 Safe) is reused from r9.

| Step | Result | Transaction |
|---|---|---|
| Create "Testnet demo" | **2,179,195 gas** (r9: 19,580,541) | [0x8337fc4b…](https://sepolia.etherscan.io/tx/0x8337fc4b6c2e46c9bcc99b2fca1c3c1139ed04b5f75bd36a285b6080ce8a65eb) |
| Mints 1–1,049, five wallets | all ok; typical 126,812 gas, a wallet's first 528,492 | lifecycle.json |
| **Mint 1,050, sent with the wallet's own estimate (2,812,006)** | **graduated in the same transaction**, 1,668,992 gas; `Minted`, `GraduationBountyPaid`, `Graduated` | [0x085fe1a2…](https://sepolia.etherscan.io/tx/0x085fe1a2826065ee15344ca14d442747254a5833b1619dcb7a71419f4a326088) |
| Pool | 262.5 tTAC / 10,500,000 tokens at 0.30% | read from chain |
| LP locked | 5,249,999,999,000 shares held by the launch (no withdraw function) | read from chain |
| Transfers open | `unlocked() = true` | read from chain |
| Bounty | 2.625 tTAC to minter-5, who sent the last mint | same transaction |
| Buy 10 tTAC | 384,207.43568099 tokens, matching Tacit's `quoteSwap`; 288,935 gas | [0x4b0bef84…](https://sepolia.etherscan.io/tx/0x4b0bef849aa36153b6432a11841f43b9acb25d22bfdfd4c5415e7b8722cb5be0) |
| Sell 100% | balance afterwards 0; 186,545 gas | [0x10eb5b5b…](https://sepolia.etherscan.io/tx/0x10eb5b5b157cfdeaa5f9c9821c4fffd5fade863e30262151c1de0ba03e096b3a) |
| Refund launch (30-min, TESTNET ONLY) | [`0xd33875760C68DA404B5ce1347045Dd73D84de1b1`](https://sepolia.etherscan.io/address/0xd33875760C68DA404B5ce1347045Dd73D84de1b1), 3 mints, deadline 17:36 UTC passed | [0xe32ec2f9…](https://sepolia.etherscan.io/tx/0xe32ec2f9c308bf65f43b0f20a25341b450a252aaff8dcc9f26db9711c6c55064) |
| Refund 1 (opens refunds) | 0.2525 tTAC back, 201,093 gas | [0x352d8617…](https://sepolia.etherscan.io/tx/0x352d86170eaeca01af32ba4256799f23d7edca307737497c124312165505f32e) |
| Refunds 2 and 3 | 0.2525 tTAC each, 92,612 gas | [0xc2f1c401…](https://sepolia.etherscan.io/tx/0xc2f1c4010184b77f7d86174792be6ace0b28cc79669869f254df92f416aab3d8), [0x9b30cf2f…](https://sepolia.etherscan.io/tx/0x9b30cf2fedc1163a7e97efae691371970d454eaa05644ff323de94225036e410) |

Afterwards the refund launch holds **0 tTAC** with `refunding() = true`. Hiccups: the public RPC's backends sometimes
answered with a block-old view (stale nonce or allowance). That made three estimates fail before sending (one mint was
then sent with a fixed limit) and made the script's progress check stop twice. Nothing reverted on chain. The script
now re-reads before stopping. The demo site for these contracts: https://tacforge-sepolia.vercel.app (its own Vercel project).
