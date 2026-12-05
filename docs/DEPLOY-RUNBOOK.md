# TacForge v0 mainnet deploy runbook

TacForge is built on Tacit. It is a community project, not an official Tacit product.

**Status: prepared, not run. Nothing has been sent to mainnet.** Claude Code never holds, reads or prints a private key
at any step. The owner types every password and runs every command that sends a transaction.

Every step that costs money or can't be undone ends in a **STOP**. Claude Code waits there for the owner's written approval.

---

## 0. Before anything: what is still needed from the owner

| Item | Why | Status |
|---|---|---|
| The Treasury **Safe address** | It becomes the Treasury's owner, fixed for good | Given: `0xA18526e8816f201d29934cBAaAF6731EfFD0668E` (2-of-3) |
| The **AI audit report link** | The site footer and risk page link to it (`web/src/lib/config.ts` `LINKS.aiAudit`) | Waiting. The owner re-runs his AI audit on `audit/flattened/*.flat.sol` |
| The **sign-off sentence** (§5) | It unlocks the broadcast | Given at the STOP |

## 1. Read-only check of the Safe (Claude Code, as soon as the owner pastes it)

```sh
cast call <SAFE> "getOwners()(address[])"  --rpc-url $MAINNET_RPC_URL
cast call <SAFE> "getThreshold()(uint256)" --rpc-url $MAINNET_RPC_URL
cast call <SAFE> "VERSION()(string)"       --rpc-url $MAINNET_RPC_URL
cast call <SAFE> "getModulesPaginated(address,uint256)(address[],address)" 0x0000000000000000000000000000000000000001 10 --rpc-url $MAINNET_RPC_URL
```

Expected: a threshold of at least 2, every owner a signer the owner recognises, version 1.4.1 or later, and no modules.
The site's Treasury page runs the same checks live, and shows a red warning if they fail.

## 2. The deployer wallet: a Foundry encrypted keystore

The deployer is a **new, single-use wallet**, used only to send the five deploy transactions (r10). It gets **no powers**:
the contracts have no owner except the Treasury, and the Treasury's owner is the Safe.

The owner runs these in their own terminal. The private key never appears on screen, in shell history or in the repo.

```sh
# Option A, recommended: create a fresh key inside an encrypted keystore (you choose the password)
cast wallet new ~/.foundry/keystores tacforge-deployer

# Option B: import an existing key (paste it at the hidden prompt, never as an argument)
cast wallet import tacforge-deployer --interactive

# Show the public address (asks for the password, prints only the address)
cast wallet address --account tacforge-deployer
```

Then send the deployer **0.06 ETH** (see §4; whatever is left goes back afterwards). It needs no TAC.

## 3. The mainnet guard sentence (decided)

`contracts/script/Deploy.s.sol` refuses to broadcast on chain id 1 unless `TACFORGE_ALLOW_MAINNET_BROADCAST` is exactly:

> `TacForge v0 is AI-reviewed, not human-audited, and the deployer has given written go-ahead`

The earlier sentence claimed a human audit, which would have been false; it was replaced on the owner's instruction.
The guard test (`test/fork/DeployFork.t.sol`) checks that the exact sentence is required.

## 4. Fork dry run of the exact deploy (done, nothing sent)

```sh
cd contracts
TREASURY_OWNER=<SAFE> forge script script/Deploy.s.sol \
  --fork-url $MAINNET_RPC_URL --sender <DEPLOYER ADDRESS>
```

Last run (**r10**): 2026-12-05, output `docs/r10/deploy-dry-run.txt` (r7: `docs/r7/deploy-dry-run.txt`), with the owner's real Safe
`0xA18526e8816f201d29934cBAaAF6731EfFD0668E` as Treasury owner and a stand-in `--sender` (the deployer wallet doesn't exist
yet). It is rerun with the real deployer as `--sender` at the STOP in §5.

Result (r10): **5 transactions** (Treasury, TacForgeMint implementation, TacForgeToken implementation, TacForgeFactory,
TacForgeActivator); every `checkDeployment` check passes, including Treasury owner = the Safe with threshold 2.
Forge's estimate is 7,287,631 gas with its safety margin; the same deploy on a local mainnet fork used **5,605,849 gas**
(323,089 + 2,260,584 + 835,924 + 1,622,279 + 563,973). Under Glamsterdam pricing (Sepolia) the largest transaction is
the mint implementation at 15,939,972 gas, under the 16,777,216 cap (docs/GAS.md).

| Gas price | Cost |
|---|---|
| 0.11 gwei (30-day median) | 0.0008 ETH |
| 0.44 gwei (90th percentile) | 0.0032 ETH |
| 2.5 gwei | 0.018 ETH |
| 6.95 gwei (at the time of the dry run, a spike) | 0.050 ETH |
| 30 gwei | 0.22 ETH |

Funding the deployer with 0.06 ETH covers anything up to about 8 gwei. Recommendation: send when gas is below 1 gwei.

## 5. STOP: the owner's sign-off

Claude Code stops here and shows the owner:
- the commit hash to deploy, and that the AI audit was run on exactly that commit's `audit/flattened/` files;
- the fork dry run, rerun with the real Safe and deployer;
- the Safe check from §1.

**Nothing below happens until the owner writes his sign-off sentence**, naming the commit and the Safe, for example:

> "I approve the TacForge v0 mainnet deploy of commit `<hash>` with Treasury owner `<SAFE>`."

## 6. The broadcast (the owner runs it)

```sh
cd contracts
TREASURY_OWNER=<SAFE> \
TACFORGE_ALLOW_MAINNET_BROADCAST="<the guard sentence from §3>" \
forge script script/Deploy.s.sol --rpc-url $MAINNET_RPC_URL \
  --account tacforge-deployer --sender <DEPLOYER ADDRESS> --broadcast --slow
```

Foundry asks for the keystore password. The script reads no key and refuses a Treasury owner that isn't a contract.

**r10: the deploy checks itself and stops on any failure** (`Deploy.checkDeployment`, reverting with
`CheckFailed("<what>")`). It runs in the simulation, before anything is sent, and again from the chain afterwards:

```sh
forge script script/Deploy.s.sol --sig "verify(address,address,address)" <TREASURY> <FACTORY> <ACTIVATOR> \
  --rpc-url $MAINNET_RPC_URL
```

It checks: factory wiring (Treasury, TAC and its asset id, Tacit's pool and public AMM, 25-launch cap, 20 TAC fee,
zero launches); Tacit's AMM and pool point at each other (the pool keeps its AMM in an internal immutable with no getter,
so the check finds the AMM's address in the pool's code) and TAC is registered as itself; both implementations name this
factory, carry the same Tacit addresses and are **locked**; the Treasury owner is
`0xA18526e8816f201d29934cBAaAF6731EfFD0668E` with **threshold 2**; and the activator wiring. If the verify run fails
after a broadcast, nothing is announced and the site stays in preview: the contracts can't be changed, only abandoned.

## 7. After the deploy, in this order (each step stops for the owner's approval before it starts)

| | Step | Who | Notes |
|---|---|---|---|
| a | Run the `verify` read-back above; verify the 5 contracts on Etherscan (`forge verify-contract`, the owner's Etherscan API key in their own shell), check the runtime bytecode matches a fresh build of the approved commit; record the addresses in `docs/DEPLOYMENTS.md` and the site config | Claude Code | Read-only wiring check: factory → Treasury, Tacit addresses, `MAX_LAUNCHES = 25`, `launchCount = 0`, Treasury owner = the Safe |
| b | **GRTEST**, from the owner's dedicated test wallet (`docs/LAUNCH-CHECKLIST.md` §4.2) | The owner runs the script | Expected **net cost about 151.45 TAC** (1,050 × 0.2525 + 20 launch fee − 2.625 bounty − ~131.05 sold back) + at most ~116M gas (0.013 ETH at 0.11 gwei, 0.29 ETH at 2.5 gwei). Fund 286 TAC |
| c | Make the GitHub repo public, after the secrets and history scan | The owner | |
| d | Host the site. **Proposal: Vercel** (the site is Next.js 16; the owner already uses Vercel). The owner provides the account and domain. Set the mainnet config and a paid RPC, deploy to a preview first, run the page tests against it, then confirm the **LOCAL TEST DATA** banner is gone | Claude Code, the owner's accounts | The banner hides only when the RPC reports chain id 1 |
| e | Start the monitor with the owner's Discord webhook (`ALERT_WEBHOOK_URL`, kept in the host's secret store, never in the repo) | Claude Code sets up | Read-only, no key |
| f | **RFTEST** (`docs/LAUNCH-CHECKLIST.md` §4.1): create, 3 mints of 10,000 tokens (0.7575 TAC), wait 7 days, refund in full | The owner signs | Cost: 20 TAC launch fee to the Treasury + about 3.1M gas |

The gasless relayer and the private-path activator are **not started** at any step: Tacit hasn't confirmed Q4/Q8. The
services refuse to start with them on when `CHAIN_ID=1`.
