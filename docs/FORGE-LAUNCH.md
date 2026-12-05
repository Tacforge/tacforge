# $FORGE: the first launch (prepared, NOT sent)

TacForge is built on Tacit. It is a community project, not an official Tacit product.

**Status: prepared only.** Nothing here has been sent. It needs (1) the mainnet deploy, after the owner's written
sign-off, and (2) the owner's explicit "yes" for this transaction. $FORGE goes through the same factory and rules as
every launch: 1,050 mints at 0.25 TAC, 21,000,000 supply, half to minters and half to the locked pool, **0% to the
creator or team**. The creator pays the 20 TAC launch fee like anyone else and gets no tokens for it.

## 1. Name checks (pass)

| Check | Input | Result |
|---|---|---|
| `isReservedName` | `Forge` | `false`: allowed (not "Tacit Token", contains neither "TacForge" nor "Official") |
| `isReservedSymbol` | `FORGE` | `false`: allowed (not "TAC") |
| Length | 5 / 5 bytes | within 32 / 11 |

Read from the r10 factory on a local mainnet fork (2026-12-05). A full dry run there created the launch and the token
read back `name() = "Forge"`, `symbol() = "FORGE"`, `totalSupply() = 21,000,000e18`.

## 2. The two transactions, from the creator wallet

`<FACTORY>` is the TacForgeFactory address, known only after the deploy (it depends on the deployer's nonce).

**Tx 1: approve exactly 20 TAC to the factory.** To TAC `0xA1313eb9f3A445606D9583bcAc3ebeB56a858279`:

```
approve(<FACTORY>, 20000000000000000000)
0x095ea7b3 <FACTORY, left-padded to 32 bytes> 000000000000000000000000000000000000000000000001158e460913d00000
```

**Tx 2: create the launch.** To `<FACTORY>`, value 0, `createLaunch(("Forge","FORGE",""))`. This calldata doesn't
depend on the factory address:

```
0x90ca6719
0000000000000000000000000000000000000000000000000000000000000020
0000000000000000000000000000000000000000000000000000000000000060
00000000000000000000000000000000000000000000000000000000000000a0
00000000000000000000000000000000000000000000000000000000000000e0
0000000000000000000000000000000000000000000000000000000000000005
466f726765000000000000000000000000000000000000000000000000000000
0000000000000000000000000000000000000000000000000000000000000005
464f524745000000000000000000000000000000000000000000000000000000
0000000000000000000000000000000000000000000000000000000000000000
```

(Metadata URI empty. To attach an image or description, set it before sending; the calldata changes.)

Rebuild and check both with:

```sh
cast calldata "approve(address,uint256)" <FACTORY> 20000000000000000000
cast calldata "createLaunch((string,string,string))" '("Forge","FORGE","")'
```

## 3. Exact cost

| | Amount |
|---|---|
| Launch fee (to the Treasury, not refundable) | **20 TAC** |
| Gas: approve | 45,922 (first TAC approval from the wallet) |
| Gas: createLaunch | 522,550 (the factory's first launch; later launches 439,408) |
| **Gas total** | **568,472** |
| At the current mainnet gas price, 1.249 gwei (block 26,565,388, 2026-12-05) | **0.000710 ETH** |
| At the 30-day median 0.11 gwei / at 2.5 gwei | 0.000063 ETH / 0.001421 ETH |

Gas measured with real transactions on a local fork of mainnet with the r10 contracts (`docs/r10/gas-mainnet-fork.json`).
Under Glamsterdam pricing the same launch costs about 2.18M gas (Sepolia, docs/GAS.md).

## 4. After it is sent

The site's "First launch" spot (home page) changes from "Not created yet" to a link, but only if the factory's
first launch really is Forge / FORGE. If anyone else's launch came first, the spot disappears instead.
