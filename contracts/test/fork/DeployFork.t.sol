// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {Deploy} from "../../script/Deploy.s.sol";
import {TacForgeFactory} from "../../src/TacForgeFactory.sol";
import {TacForgeMint} from "../../src/TacForgeMint.sol";
import {TacForgeToken} from "../../src/TacForgeToken.sol";

interface ITacMint {
    function mint(address to, uint256 amount) external;
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// Stand-in for the Treasury multisig in a dry run: any contract (the real one will be a Safe).
contract FakeMultisig {}

/// Runs the deploy script's deployment on a mainnet fork pinned to a fixed block, then a real launch and mint.
contract DeployForkTest is Test {
    uint256 constant FORK_BLOCK = 26_565_000; // r10: after the owner's Treasury Safe was created
    address constant POOL = 0x000000000Ed1eabD231Be41d93b719056F7febFC;

    Deploy internal script;

    function setUp() public {
        string memory rpc = vm.envOr("MAINNET_RPC_URL", string("https://eth-mainnet.public.blastapi.io"));
        vm.createSelectFork(rpc, FORK_BLOCK);
        script = new Deploy();
    }

    function test_deployDryRunWiresEverythingToTacit() public {
        address multisig = script.MAINNET_SAFE(); // the owner's real 2-of-3 Safe, read on the fork
        Deploy.Deployed memory d = script.deploy(multisig, address(script));
        script.checkDeployment(d, multisig);
        assertEq(d.factory.TREASURY(), address(d.treasury));
        assertEq(d.factory.TAC(), script.TAC());
        assertEq(d.factory.TAC_ASSET_ID(), script.TAC_ASSET_ID());
        assertEq(d.factory.POOL(), script.CONFIDENTIAL_POOL());
        assertEq(d.factory.PUBLIC_AMM(), script.PUBLIC_AMM());
        assertEq(address(d.activator.ROUTER()), script.ROUTER());
        assertEq(d.treasury.owner(), multisig);

        // A real launch and a real mint on the freshly deployed factory, against Tacit's live contracts.
        address creator = makeAddr("creator");
        ITacMint tac = ITacMint(script.TAC()); // cached: a getter call inside a pranked call would consume the prank
        vm.prank(POOL);
        tac.mint(creator, 100e18);
        vm.startPrank(creator);
        tac.approve(address(d.factory), type(uint256).max);
        (address mintAddr, address tokenAddr) =
            d.factory.createLaunch(TacForgeFactory.LaunchParams("Dry Run", "DRY", "ipfs://dry"));
        tac.approve(mintAddr, type(uint256).max);
        TacForgeMint(mintAddr).mint(creator);
        vm.stopPrank();
        assertEq(TacForgeToken(tokenAddr).balanceOf(creator), 10_000e18);
        assertEq(tac.balanceOf(address(d.treasury)), 20e18, "launch fee reached the Treasury");
    }

    /// r10: the post-deploy checks stop the run if anything is off: wrong Treasury owner, unlocked implementations.
    function test_checkDeploymentRejectsAWrongOwner() public {
        address notTheSafe = address(new FakeMultisig());
        Deploy.Deployed memory d = script.deploy(notTheSafe, address(script));
        address safe = script.MAINNET_SAFE(); // read before expectRevert, which applies to the next call
        vm.expectRevert(abi.encodeWithSelector(Deploy.CheckFailed.selector, "Treasury owner"));
        script.checkDeployment(d, safe);
        vm.expectRevert(abi.encodeWithSelector(Deploy.CheckFailed.selector, "Treasury owner is the owner's Safe"));
        script.checkDeployment(d, notTheSafe);
    }

    function test_mainnetBroadcastGuard() public view {
        assertTrue(script.broadcastAllowed(1, false, ""), "simulation on mainnet is fine");
        assertFalse(script.broadcastAllowed(1, true, ""), "broadcast on mainnet without the ack is refused");
        assertFalse(script.broadcastAllowed(1, true, "yes"), "a vague ack is refused");
        assertFalse(script.broadcastAllowed(1, true, "I have a human audit"), "the old, now-false sentence is refused");
        assertTrue(script.broadcastAllowed(1, true, "TacForge v0 is AI-reviewed, not human-audited, and the deployer has given written go-ahead"));
        assertTrue(script.broadcastAllowed(31337, true, ""), "local chains are fine");
    }
}
