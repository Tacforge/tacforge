# TacForge on Sepolia (public testnet demo)

TacForge is built on Tacit. It is a community project, not an official Tacit product.

**Testnet only. Tokens here have no value.** tTAC is not TAC. Nothing in this document touches mainnet or real funds.

## 1. Tacit's public AMM on Sepolia

Checked 2026-12-05: Tacit's public AMM is **not** on Sepolia. None of Tacit's mainnet addresses have code there, and
Tacit's own Sepolia pool (`0x991726A547DCdB57ba660E395D9c7D7C3FcAdF79`) is an earlier version with no public-AMM
entry points.

So Tacit's contracts were deployed to Sepolia **unmodified**, from Tacit's MIT-licensed source, using **Tacit's own
deploy script** (`contracts/script/DeployConfidentialPool.s.sol`), which documents a Sepolia run.

| | |
|---|---|
| Source | https://github.com/z0r0z/tacit, commit `f8af997f26c54b4053ac66e110ac47f607fd10e3` (MIT) |
| Toolchain | Foundry 1.5.1 and forge-std v1.16.1 / solady v0.1.26, exactly as Tacit's CI pins them; official solc 0.8.36 and 0.8.37, checked against their published SHA-256 |
| Bytecode identity | Tacit's own `verify-pool-size.sh`: compiled ConfidentialPool matches Tacit's pinned reviewed artifact (`0x23e4e93f…d563`). Each deployed contract was then compared byte for byte with the compiled code (constructor-set values and the library address blanked): all five identical |
| Inputs | `SP1_VERIFIER` = `0x6F9a1D26e398295129bd523748b7fC7e3d801d68` (SP1 Groth16 verifier leaf v6.1.0, the one Tacit's own Sepolia pool uses; the public AMM path never verifies proofs). Program vkey: Tacit's pinned default. No Bitcoin relay, factory, collateral engine or tETH link (the script's defaults). Permit2 and zRouter: the script's defaults, both present on Sepolia |
| Deployer | `0xfe59e401cA840100b1Cb0C3361925745Ee8EdBF1` (throwaway testnet wallet) |

| Contract | Address | Deploy tx |
|---|---|---|
| ReflectionLib (library) | [`0x141E653dE94438258fDAb245896C189F56522554`](https://sepolia.etherscan.io/address/0x141E653dE94438258fDAb245896C189F56522554) | [tx](https://sepolia.etherscan.io/tx/0x2021319cdce9178dd049ebddf9fe798719dc6e5f6f6f19aa22c2d267dda029d2) |
| TacitPublicAmm | [`0x95d389dDb80c2d3253D947991a628D3Cc737Df84`](https://sepolia.etherscan.io/address/0x95d389dDb80c2d3253D947991a628D3Cc737Df84) | [tx](https://sepolia.etherscan.io/tx/0x35fef29cee69559bcda99d267071c47f0d6bd97fc3ecbc044ce8450d7db8a7d9) |
| ConfidentialPool | [`0xF7FE2Cfa2bf72DdFE1dDb034297206A1B63951A5`](https://sepolia.etherscan.io/address/0xF7FE2Cfa2bf72DdFE1dDb034297206A1B63951A5) | [tx](https://sepolia.etherscan.io/tx/0x531d2b5046b6bdf8c40e5d9e97b4d266555ae6f61fe34ce332a831dd89ba8d85) |
| AMM `initialize(pool)` | | [tx](https://sepolia.etherscan.io/tx/0x69642525277d237ce3d0ee2392c0a33d112a4d7897a6c31277de80a9c8bc738f) |
| tTAC registered in the pool | asset id `0x2580eb68d10fbe12ef4a6b0546dee5bee25f89e888f9433c4ed4dd06ff2a079a` | [tx](https://sepolia.etherscan.io/tx/0xc7b1782732426b5b1484ef6806a12b6e14792a3e17a0411b1f76105a4f51c52f) |
| ConfidentialRouter | [`0xD4DEb00AC1f9D4bAB156D14a38D8d951044e4898`](https://sepolia.etherscan.io/address/0xD4DEb00AC1f9D4bAB156D14a38D8d951044e4898) | [tx](https://sepolia.etherscan.io/tx/0xda4168bef383ed62753d683415e0146fa7af83f6c2a6ee7fbd51b354213ed65b) |
| TacitRelayer | [`0xC0ea20de63f90079561aaf19EbF49f4b4a9a334a`](https://sepolia.etherscan.io/address/0xC0ea20de63f90079561aaf19EbF49f4b4a9a334a) | [tx](https://sepolia.etherscan.io/tx/0x7ad55cf0fce30521600143aa852aee43e8454571f92175913b3a98a3bf171728) |

Raw broadcast records: `docs/sepolia/tacit-deploy-broadcast.json`.

## 2. tTAC (testnet stand-in for TAC)

[`0x18717d3E72e07e7BF7d28F2224b416C6A10ce800`](https://sepolia.etherscan.io/address/0x18717d3E72e07e7BF7d28F2224b416C6A10ce800),
[deploy tx](https://sepolia.etherscan.io/tx/0xc9287c8b1ebdbe5a369599012ceb75bb8eac934b8d9f9b7be058c06d98266d88). Source `contracts/testnet/TestTac.sol`.
Name "Test TAC (Sepolia testnet, no value)", symbol tTAC, 18 decimals. `faucet()` gives anyone 100 tTAC once an hour.
No owner, no admin, no other way to create it.

**One difference from mainnet:** real TAC is a Bitcoin-bridged asset that the Tacit pool mints and burns. tTAC is a
plain ERC-20 the pool holds in escrow. It is registered with the same unit scale (1e10) and decimals (18) as TAC, so
every TacForge amount and pool calculation is the same; only where the pool keeps TAC differs.

## 3. TacForge on Sepolia

The **mainnet contracts, unchanged** (`contracts/src`), deployed by `contracts/script/sepolia/DeploySepolia.s.sol`, which
repeats `script/Deploy.s.sol`'s deployment and wiring checks with the Sepolia addresses above (tTAC in place of TAC).
Every parameter is a constant in the contracts, so they are the mainnet values: 0.25 per mint plus a 1% fee, 1,050 mints
of 10,000 tokens, a 7-day mint window, 20 launch fee, 25-launch cap.

| Contract | Address | Deploy tx |
|---|---|---|
| Treasury | [`0x92AdA49A208487B7EC0087E0A91931C5462A7072`](https://sepolia.etherscan.io/address/0x92AdA49A208487B7EC0087E0A91931C5462A7072) | [tx](https://sepolia.etherscan.io/tx/0xd2763c5b68163b34bed6b3f6498332765e3f3c0b2c7b72feb0f8e51b4492dfb3) |
| TacForgeFactory | [`0xdB7d549064237480Bac664854E4BB415CF189a13`](https://sepolia.etherscan.io/address/0xdB7d549064237480Bac664854E4BB415CF189a13) | [tx](https://sepolia.etherscan.io/tx/0x3ad6096cd76aef323360aedfae48bc89b857230f36fd717089ea989049b605ad) |
| TacForgeActivator | [`0x7F35B5773e06ad983fd460436540Ecb0eccf1e36`](https://sepolia.etherscan.io/address/0x7F35B5773e06ad983fd460436540Ecb0eccf1e36) | [tx](https://sepolia.etherscan.io/tx/0xa0c381215c7e8febacec164dea68d985aeb0f08f9c4a6d409a1b534701e1f256) |
| **TacForgeFactoryShortWindowTestnet** (testnet only, see below) | [`0x267fbb3D0e1e68763aA5D1184D7dAFCB0bB40947`](https://sepolia.etherscan.io/address/0x267fbb3D0e1e68763aA5D1184D7dAFCB0bB40947) | [tx](https://sepolia.etherscan.io/tx/0x39bea5b7a2c52819cbdbda8d1f32e0dac4d6126171cd1eeedb1f846245151c35) |

**Treasury owner:** a Sepolia 2-of-3 Safe, [`0x34200221A631B48663A421b951494b8da10AF8f1`](https://sepolia.etherscan.io/address/0x34200221A631B48663A421b951494b8da10AF8f1)
([create tx](https://sepolia.etherscan.io/tx/0xd77b07846293e8f3c852554088aea060a5dc115955cec33aec552a64674202a6)): Safe v1.4.1 (SafeL2 singleton
`0x29fcB43b…C762`, official proxy factory `0x4e1DCf7A…ec67`), threshold 2, signers three throwaway testnet wallets, no
modules. The same profile the site's Treasury page requires on mainnet.

**TESTNET ONLY: the short-window factory.** Sepolia's clock can't be fast-forwarded, so refunds are demonstrated with a
copy of `TacForgeFactory` and `TacForgeMint` whose mint window is **30 minutes instead of 7 days**. It is generated by
`contracts/testnet/short-window/generate.py` (`--check` proves the copies differ from `src/` only in that constant,
the contract names, import paths and a constructor guard that refuses every chain but Sepolia). Its launches pay the
same Treasury. It is not mainnet code and must never be deployed to mainnet. Launches made by it are labelled as such.

Raw broadcast records: `docs/sepolia/tacforge-deploy-broadcast.json`.

## Verification

Every contract in this document is verified on **Etherscan** (Sepolia) and the six in sections 1–2 also on
**Sourcify**.

## Gas on Sepolia (important)

Sepolia now runs a later Ethereum upgrade that charges far more for creating state than Foundry 1.5.1 models:
deploying tTAC took **4,137,413 gas** against Foundry's local estimate of 783,643 (5.3×), and the first attempt ran out
of gas ([failed tx](https://sepolia.etherscan.io/tx/0xdaa53bcc067479330337b4791cfe8f0bcd0f59eec45728b6b0233aa7383dd54d), nonce 0, cost under
0.000002 ETH). Every broadcast since then uses a 10× gas-limit allowance (only gas used is paid). There is no
16.8M per-transaction cap on Sepolia today (a 60M-limit transaction was accepted:
[tx](https://sepolia.etherscan.io/tx/0x1719318bc6352b46ab15e647cbf77749edeff6036551b513ae841585fb991376)).
The same pricing makes TacForgeFactory's deployment cost **34,064,529 gas** on Sepolia (the whole three-contract deploy
was 7,380,591 gas under mainnet's current rules). That would exceed mainnet's current 16,777,216 per-transaction cap if
both the pricing and the cap applied together. If this pricing reaches mainnet, TacForge's gas figures (graduation floor, relayer estimates, the deploy runbook's
costs) must be re-measured; the Sepolia lifecycle will show whether graduation still fits.
