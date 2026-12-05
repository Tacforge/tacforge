# TacForge contracts

TacForge is built on Tacit. It is a community project, not an official Tacit product. **v0 is unaudited.**

| Contract | Role |
|---|---|
| `TacForgeFactory` | Creates launches. v0 is capped at 25 launches, a fixed 0.25 TAC per mint, and a 20 TAC launch fee to the Treasury. |
| `TacForgeMint` | One per launch: 1,050 fixed-size mints of 10,000 tokens for 0.25 TAC + 1%. Graduates into Tacit's AMM inside the last mint, then holds that liquidity forever. Refunds failed launches. |
| `TacForgeToken` | 21,000,000 supply. No owner, mint or burn. Locked until graduation (G10, G14). |
| `Treasury` | Receives every fee. Owned by a multisig, which can't renounce ownership. |
| `TacForgeActivator` | Runs a Tacit exit recipe through `ConfidentialRouter.activateExit` and pays the recipe's TAC tip to whoever runs it. |

The full spec is `../docs/SPEC.md`; security notes are in `../docs/SECURITY.md`.

```sh
forge build
forge test                                   # unit, fuzz, invariant and mainnet-fork tests
forge coverage --no-match-coverage "test|script"
```

The fork tests read `MAINNET_RPC_URL`. Without it, they fall back to a public RPC that serves the pinned fork block. No keys are needed.
