// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {Treasury} from "../src/Treasury.sol";
import {TacForgeFactory} from "../src/TacForgeFactory.sol";
import {TacForgeMint} from "../src/TacForgeMint.sol";
import {TacForgeToken} from "../src/TacForgeToken.sol";
import {TacForgeActivator} from "../src/TacForgeActivator.sol";
import {IConfidentialPool} from "../src/interfaces/ITacit.sol";

interface ISafe {
    function getThreshold() external view returns (uint256);
    function getOwners() external view returns (address[] memory);
}

interface IPublicAmmView {
    function POOL() external view returns (address);
}

/// @title Deploy
/// @notice Deploys TacForge v0 (r10: clones) against Tacit's mainnet contracts, in five transactions:
///         Treasury, the launch implementation, the token implementation, the factory, the activator. Each is a single
///         contract deployment, small enough to stay under 16,777,216 gas in total under both today's rules and
///         Glamsterdam's (EIP-8037) pricing (docs/GAS.md).
/// @dev    Inputs are public addresses only. This script never reads a private key: the signer is chosen on the command
///         line (`--account` keystore, `--ledger`, or `--unlocked` on a local node).
///
///         Mainnet: the Treasury owner is fixed to the Safe below, and broadcasting on chain id 1 reverts unless
///         TACFORGE_ALLOW_MAINNET_BROADCAST is exactly MAINNET_ACK. Simulations (no --broadcast) always run.
///
///         Every guarantee the deploy can check is checked twice and stops the run if it fails (`checkDeployment`):
///         in the simulation, before anything is sent, and after the broadcast against the chain itself:
///           forge script script/Deploy.s.sol --sig "verify(address,address,address)" <TREASURY> <FACTORY> <ACTIVATOR> \
///             --rpc-url $MAINNET_RPC_URL
contract Deploy is Script {
    address public constant CONFIDENTIAL_POOL = 0x000000000Ed1eabD231Be41d93b719056F7febFC;
    address public constant PUBLIC_AMM = 0x00000000E36C7EC997CC59DCda9E03673B448119;
    address public constant ROUTER = 0x000000005dA3E3B73726af3c774Deeb9472D4992;
    address public constant TAC = 0xA1313eb9f3A445606D9583bcAc3ebeB56a858279;
    bytes32 public constant TAC_ASSET_ID = 0xf0bbe868af10c6c67652a99709bf32048d1aa7194efe3e9a1ef1bde43f94762b;
    /// The owner's 2-of-3 Treasury Safe. On mainnet the Treasury owner must be exactly this, with threshold 2.
    address public constant MAINNET_SAFE = 0xA18526e8816f201d29934cBAaAF6731EfFD0668E;
    uint256 public constant MAINNET_SAFE_THRESHOLD = 2;

    string internal constant MAINNET_ACK = "TacForge v0 is AI-reviewed, not human-audited, and the deployer has given written go-ahead";

    error MainnetBroadcastNotAuthorised();
    error TreasuryOwnerMustBeAContract();
    error TacitNotFound();
    error CheckFailed(string what);

    struct Deployed {
        Treasury treasury;
        TacForgeFactory factory;
        TacForgeActivator activator;
    }

    function run() external returns (Deployed memory d) {
        address treasuryOwner = block.chainid == 1 ? MAINNET_SAFE : vm.envAddress("TREASURY_OWNER");
        _guardMainnet();
        _checkTacit();
        // The Treasury owner must be the multisig: a contract, never a plain key. (A local test chain may allow an EOA
        // with TACFORGE_ALLOW_EOA_TREASURY_OWNER=1, which is refused on chain id 1.)
        bool allowEoa = block.chainid != 1 && vm.envOr("TACFORGE_ALLOW_EOA_TREASURY_OWNER", false);
        if (treasuryOwner.code.length == 0 && !allowEoa) revert TreasuryOwnerMustBeAContract();

        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();
        d = deploy(treasuryOwner, deployer);
        vm.stopBroadcast();

        checkDeployment(d, treasuryOwner);

        console.log("Treasury               ", address(d.treasury));
        console.log("TacForgeMint impl      ", d.factory.MINT_IMPLEMENTATION());
        console.log("TacForgeToken impl     ", d.factory.TOKEN_IMPLEMENTATION());
        console.log("TacForgeFactory        ", address(d.factory));
        console.log("TacForgeActivator      ", address(d.activator));
        console.log("Treasury owner         ", treasuryOwner);
    }

    /// The deployment itself. `deployer` is the account whose CREATEs these are (the broadcaster, or this contract in
    /// tests): the implementations must name the factory, so its address is predicted from the deployer's nonce.
    function deploy(address treasuryOwner, address deployer) public returns (Deployed memory d) {
        d.treasury = new Treasury(treasuryOwner);
        address predicted = vm.computeCreateAddress(deployer, vm.getNonce(deployer) + 2);
        TacForgeMint mintImpl = new TacForgeMint(predicted, TAC, TAC_ASSET_ID, CONFIDENTIAL_POOL, PUBLIC_AMM);
        TacForgeToken tokenImpl = new TacForgeToken(CONFIDENTIAL_POOL, predicted);
        d.factory = new TacForgeFactory(
            address(d.treasury), TAC, TAC_ASSET_ID, CONFIDENTIAL_POOL, PUBLIC_AMM, address(mintImpl), address(tokenImpl)
        );
        if (address(d.factory) != predicted) revert CheckFailed("factory address prediction");
        d.activator = new TacForgeActivator(ROUTER, TAC);
    }

    /// Read-only, against the deployed contracts on the chain this runs on. Stops (reverts) at the first failure.
    function verify(address treasury, address factory, address activator) external view {
        Deployed memory d = Deployed(Treasury(treasury), TacForgeFactory(factory), TacForgeActivator(activator));
        address owner = block.chainid == 1 ? MAINNET_SAFE : d.treasury.owner();
        checkDeployment(d, owner);
        console.log("All deployment checks passed on chain", block.chainid);
    }

    /// Every check the deploy can make: wiring, Tacit's addresses, the Treasury's owner, and locked implementations.
    function checkDeployment(Deployed memory d, address treasuryOwner) public view {
        TacForgeFactory f = d.factory;
        // Factory wiring: Treasury, Tacit's TAC, pool and public AMM, a fresh capped factory.
        _check(f.TREASURY() == address(d.treasury), "factory.TREASURY is the Treasury");
        _check(f.TAC() == TAC && f.TAC_ASSET_ID() == TAC_ASSET_ID, "factory TAC and TAC asset id");
        _check(f.POOL() == CONFIDENTIAL_POOL, "factory.POOL is Tacit's ConfidentialPool");
        _check(f.PUBLIC_AMM() == PUBLIC_AMM, "factory.PUBLIC_AMM is Tacit's public AMM");
        _check(f.MAX_LAUNCHES() == 25 && f.LAUNCH_FEE() == 20e18, "v0 cap and launch fee");
        _check(f.launchCount() == 0, "fresh factory");
        // Tacit itself: the AMM and pool point at each other, and TAC is registered as itself.
        _check(IPublicAmmView(PUBLIC_AMM).POOL() == CONFIDENTIAL_POOL, "Tacit AMM.POOL is the pool");
        // The pool keeps its AMM as an internal immutable (ConfidentialPool.sol:255), which has no getter: an immutable
        // lives in the deployed code, so the AMM's address must appear in the pool's code.
        _check(_codeContains(CONFIDENTIAL_POOL.code, abi.encodePacked(PUBLIC_AMM)), "Tacit pool's code embeds the AMM");
        (bool registered, address underlying,,,,) = IConfidentialPool(CONFIDENTIAL_POOL).assets(TAC_ASSET_ID);
        _check(registered && underlying == TAC, "TAC registered in Tacit's pool");
        // Implementations: wired to the same addresses, initialisable only by this factory, and locked.
        TacForgeMint mi = TacForgeMint(f.MINT_IMPLEMENTATION());
        TacForgeToken ti = TacForgeToken(f.TOKEN_IMPLEMENTATION());
        _check(address(mi).code.length != 0 && address(ti).code.length != 0, "implementations deployed");
        _check(mi.FACTORY() == address(f) && ti.FACTORY() == address(f), "implementations name this factory");
        _check(mi.TAC() == TAC && address(mi.POOL()) == CONFIDENTIAL_POOL && address(mi.PUBLIC_AMM()) == PUBLIC_AMM, "mint implementation wiring");
        _check(ti.CONFIDENTIAL_POOL() == CONFIDENTIAL_POOL, "token implementation wiring");
        _check(mi.initialized() && ti.initialized(), "implementations locked");
        _check(address(mi.TOKEN()) == address(0) && ti.totalSupply() == 0, "implementations hold no launch");
        // Treasury: owned by the Safe; on mainnet, exactly the owner's Safe with threshold 2.
        _check(d.treasury.owner() == treasuryOwner, "Treasury owner");
        if (block.chainid == 1) {
            _check(treasuryOwner == MAINNET_SAFE, "Treasury owner is the owner's Safe");
            _check(ISafe(MAINNET_SAFE).getThreshold() == MAINNET_SAFE_THRESHOLD, "Safe threshold is 2");
        }
        // Activator.
        _check(address(d.activator.ROUTER()) == ROUTER && address(d.activator.TAC()) == TAC, "activator wiring");
    }

    function _codeContains(bytes memory code, bytes memory needle) internal pure returns (bool) {
        if (needle.length > code.length) return false;
        bytes32 h = keccak256(needle);
        for (uint256 i; i <= code.length - needle.length; ++i) {
            bytes32 w;
            assembly ("memory-safe") {
                w := keccak256(add(add(code, 0x20), i), mload(needle))
            }
            if (w == h) return true;
        }
        return false;
    }

    function _check(bool ok, string memory what) internal pure {
        if (!ok) revert CheckFailed(what);
    }

    function _guardMainnet() internal view {
        bool broadcasting = vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)
            || vm.isContext(VmSafe.ForgeContext.ScriptResume);
        string memory ack = vm.envOr("TACFORGE_ALLOW_MAINNET_BROADCAST", string(""));
        if (!broadcastAllowed(block.chainid, broadcasting, ack)) revert MainnetBroadcastNotAuthorised();
    }

    /// Simulations always run; broadcasting runs anywhere except chain id 1, where it needs the exact acknowledgement.
    function broadcastAllowed(uint256 chainId, bool broadcasting, string memory ack) public pure returns (bool) {
        if (chainId != 1 || !broadcasting) return true;
        return keccak256(bytes(ack)) == keccak256(bytes(MAINNET_ACK));
    }

    function _checkTacit() internal view {
        if (CONFIDENTIAL_POOL.code.length == 0 || PUBLIC_AMM.code.length == 0 || ROUTER.code.length == 0) {
            revert TacitNotFound();
        }
        (bool registered, address underlying,,,,) = IConfidentialPool(CONFIDENTIAL_POOL).assets(TAC_ASSET_ID);
        if (!registered || underlying != TAC) revert TacitNotFound();
    }
}
