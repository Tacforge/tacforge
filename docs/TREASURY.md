# TacForge community treasury

**0% to creators. 0% to the team.**

Mint fees pay the graduation bounty; the mint price goes into each token's own locked pool. The only fee the Treasury receives is the 20 TAC launch fee.

## Address

| Chain | Treasury | Owner |
|---|---|---|
| Ethereum mainnet | `TBD: placeholder until deployment` | Multisig, with signers named publicly below |

The address is an **immutable constructor argument** of the TacForge factory, so no one can change where launch fees go.
Launch contracts hold no Treasury address at all, so no mint TAC can reach it. The web app shows the address in the footer
and on the Treasury page, with its owner and signers read live.

### Signers

`TBD`: each signer is named publicly before the Treasury receives any funds, with the multisig threshold.

## What flows in

| Source | Amount | When |
|---|---|---|
| Launch fee | 20 TAC per launch | When the launch is created (not refunded) |
| Relayer surplus (only if the relayer is ever switched on) | Whatever the gasless relayer and private-mint bot earned above their gas | They are **off at launch** (Tacit hasn't confirmed Q4/Q8). If turned on later: gas plus a 10% buffer, a 0.05 ETH gas buffer, and a weekly sweep of every other TAC here, listed as "Relayer surplus" |

**Mint fees don't come here.** Each mint costs 0.25 TAC plus a 0.0025 TAC fee for 10,000 tokens. The fees stay in the
launch contract until graduation; then all of them (2.625 TAC) go, as the graduation bounty, to whoever sends the last
(1,050th) mint, which pays the gas that opens the pool. The 262.5 TAC of mint price goes into the token's locked pool.
If a launch fails, minters get the full 0.2525 TAC back.

No fee ever goes to the creator, to the TacForge team, or to any other individual, except the fixed graduation bounty that pays for graduation gas (guarantee G15 in `docs/SPEC.md`, r5).

**The relayer and bot.** They pay users' gas in ETH and are paid back in TAC, with a 10% buffer because gas can rise
between the quote and the transaction. Their wallet is dedicated to them and keeps only a 0.05 ETH gas buffer. Every
week a sweep (`services/src/sweep`) swaps just enough of the collected TAC into ETH, through Tacit's public AMM, to
refill that buffer, and sends all the remaining TAC here. Nothing is kept by the team. The wallet's address is public
(`web/src/lib/team.ts`) and the monitor warns if a sweep is more than 8 days late or the wallet holds more than
0.1 ETH. This is enforced by operations and visible on-chain, not by a contract.
The Treasury contract can only send out its own balance. It has no power over any launch, token or pool.

## What the funds are for

1. **Relayer gas:** the gas for the relayer and activator bots, if and when they are switched on.
2. **Hosting:** the site, RPC and monitoring.
3. **Bug bounty:** rewards for responsibly disclosed vulnerabilities.
4. **Future audits:** a human audit of TacForge (v0 is AI-reviewed only), and audits of later versions.

## Spending commitment

Every outgoing transaction is published, with its date, amount, recipient, purpose and transaction hash, in a public
ledger (`docs/TREASURY-LEDGER.md` in this repo) within 7 days of execution. The on-chain history of the address above is
the source of truth, and the ledger must reconcile with it.
