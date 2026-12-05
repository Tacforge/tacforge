import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Board } from "@/components/Board";
import { RugCheckPanel } from "@/components/bits";
import { CreateForm } from "@/components/CreateForm";
import { Footer, NetworkBanner } from "@/components/Frame";
import { MintPanel, type MintPanelProps } from "@/components/MintPanel";
import { TradePanel, type TradePanelProps } from "@/components/TradePanel";
import { TAC_ASSET_ID } from "@/lib/tx";
import { OwnerWarning } from "@/components/OwnerProof";
import { classifyOwner, ownerLine } from "@/lib/owner";
import { rugCheck } from "@/lib/rugcheck";
import type { BoardRow } from "@/lib/rows";

const wallet = vi.hoisted(() => ({ account: null as string | null, readContract: vi.fn(), preview: false }));
vi.mock("@/components/Wallet", () => ({
  useWallet: () => ({
    account: wallet.account, walletChainId: 31337, hasWallet: true, connect: vi.fn(async () => wallet.account),
    wallet: vi.fn(), reader: { readContract: wallet.readContract, getBlock: vi.fn(), call: vi.fn() },
    cfg: { chainId: 31337, rpcUrl: "", factory: null, treasury: null, experimentalPrivate: false, experimentalGasless: false, relayerUrl: null, activatorServiceUrl: null, explorer: null, live: false, preview: wallet.preview },
  }),
  WalletButton: () => <button type="button">Connect wallet</button>,
}));

const E = 10n ** 18n;
beforeEach(() => { wallet.account = null; wallet.preview = false; wallet.readContract.mockReset(); });

describe("NetworkBanner", () => {
  it("shows LOCAL TEST DATA unless live mainnet", () => {
    const { rerender } = render(<NetworkBanner head={{ live: false, chainId: 31337 }} />);
    expect(screen.getByText("LOCAL TEST DATA")).toBeInTheDocument();
    rerender(<NetworkBanner head={{ live: true, chainId: 1 }} />);
    expect(screen.queryByText("LOCAL TEST DATA")).toBeNull();
  });
});

describe("Footer", () => {
  it("says Built on Tacit, not official, and lists addresses", () => {
    render(<Footer cfg={{ factory: "0x7C43fc097c1f3E0531B82Ded2b415321A78c91C4", treasury: null, activator: null, explorer: null }} />);
    expect(screen.getByText("Built on Tacit. Community project, not an official Tacit product.")).toBeInTheDocument();
    expect(screen.getByText("0x7C43fc097c1f3E0531B82Ded2b415321A78c91C4")).toBeInTheDocument();
    expect(screen.getAllByText("not deployed")).toHaveLength(2);
    expect(screen.getByText(/AI-reviewed \(not a human audit\)/)).toBeInTheDocument();
    // The repository is private until REPO_PUBLIC=1: its links are text, so no visitor lands on a 404.
    expect(screen.getByText("security notes")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /GitHub/ })).toBeNull();
    expect(screen.getAllByText("(published when the repository opens)").length).toBe(2);
  });
});

describe("Board: the team's test launches", () => {
  const r = (symbol: string, test: boolean): BoardRow => ({ mint: `0x${symbol}`, name: `${symbol} name`, symbol, status: "minting", minted: 3, priceWei: E.toString(), ageSec: 60, leftSec: 600, rugState: "pass", rugText: "4/4 pass", test });
  it("hides them by default and shows them, labelled, when asked", async () => {
    render(<Board rows={[r("REAL", false), r("RFTEST", true)]} />);
    expect(screen.queryByRole("link", { name: "RFTEST" })).toBeNull();
    expect(screen.getByText(/^1 launch,/)).toBeInTheDocument();
    const toggle = screen.getByRole("checkbox", { name: /Show the team's test launches \(1\)/ });
    await userEvent.click(toggle);
    expect(screen.getAllByRole("link", { name: "RFTEST" }).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Test launch, run by the TacForge team").length).toBeGreaterThan(0);
    expect(screen.getByText(/^2 launches,/)).toBeInTheDocument();
  });
  it("shows no toggle when there are no test launches", () => {
    render(<Board rows={[r("REAL", false)]} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("Board", () => {
  const row = (symbol: string, minted: number, status: BoardRow["status"] = "minting"): BoardRow => ({ mint: `0x${symbol}`, name: `${symbol} name`, symbol, status, minted, priceWei: (8n * E).toString(), ageSec: 3600, leftSec: 86400, rugState: "pending", rugText: "4/4 pass · liquidity locks at graduation", test: false });
  it("sorts by mints by default and re-sorts from the column header with the keyboard", async () => {
    render(<Board rows={[row("AAA", 10), row("BBB", 400), row("CCC", 1050, "graduated")]} />);
    const table = screen.getByRole("table");
    const firstCol = () => within(table).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0]!.textContent);
    expect(firstCol()[0]).toContain("CCC");
    const header = within(table).getByRole("button", { name: /Launch/ });
    header.focus();
    await userEvent.keyboard("{Enter}");
    expect(firstCol()[0]).toContain("AAA");
    expect(within(table).getByRole("columnheader", { name: /Launch/ })).toHaveAttribute("aria-sort", "ascending");
    expect(within(table).queryAllByText(/ TAC$/)).toHaveLength(0); // no price column: one fixed price for every launch
  });
});

describe("RugCheckPanel", () => {
  it("lists each check with the block it was read at", () => {
    const A = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as `0x${string}`;
    render(<RugCheckPanel rug={rugCheck({ factoryKnows: true, mintFactory: A(1), factory: A(1), tokenMint: A(2), mint: A(2), totalSupply: 21_000_000n * E, unlocked: false, graduated: false, lpShares: 0n, poolTotalShares: 0n, price: 25n * 10n ** 16n, fee: 25n * 10n ** 14n, block: 12345n })} />);
    expect(screen.getByText(/block 12,345/)).toBeInTheDocument();
    for (const l of ["Deployed by the TacForge factory", "Supply fixed at 21,000,000", "Transfer lock", "Liquidity locked", "Fixed price and fee"]) expect(screen.getByText(l)).toBeInTheDocument();
    expect(screen.getAllByText("passed")).toHaveLength(4);
    expect(screen.getByText("pending until graduation")).toBeInTheDocument();
    expect(screen.getByText("pending, not a failure")).toBeInTheDocument();
    expect(screen.getByText("4/4 pass · liquidity locks at graduation")).toBeInTheDocument();
  });
});

describe("MintPanel", () => {
  const props: MintPanelProps = {
    mint: "0x01Dfa488FA87E15c9ad3b73111D4b1122A31628e", token: "0x02Dfa488FA87E15c9ad3b73111D4b1122A31628e", symbol: "MOTH",
    price: (25n * E / 100n).toString(), fee: (25n * E / 10_000n).toString(), minted: 100, refundsOpen: false, refundsAvailable: false, minting: true,
    gasCostTac: (4n * E / 10n).toString(), bounty: (2625n * E / 1000n).toString(), experimentalPrivate: false, tacitAppUrl: "https://tacit.finance", activator: null,
  };
  it("shows price, fee separately, and the unlock rule", () => {
    render(<MintPanel {...props} />);
    expect(screen.getByText(/Mint 10,000 MOTH for/)).toHaveTextContent("Mint 10,000 MOTH for 0.25 TAC");
    expect(screen.getByText(/TAC fee \(1%\)/)).toHaveTextContent("Plus a 0.0025 TAC fee (1%), which pays whoever sends the graduating mint, to cover its gas. Total 0.2525 TAC.");
    expect(screen.getByText(/Tokens unlock at graduation/)).toBeInTheDocument();
    expect(screen.queryByText(/Gas is high right now/)).toBeNull();
    expect(screen.queryByText(/Experimental/)).toBeNull();
  });
  it("warns when graduation gas exceeds the bounty near the end", () => {
    render(<MintPanel {...props} minted={1048} gasCostTac={(3n * E).toString()} />);
    expect(screen.getByText(/Gas is high right now/)).toBeInTheDocument();
  });
  it("does not warn when gas is high but graduation is far away", () => {
    render(<MintPanel {...props} minted={100} gasCostTac={(3n * E).toString()} />);
    expect(screen.queryByText(/Gas is high right now/)).toBeNull();
  });
  it("shows the refund button when refunds are available", () => {
    render(<MintPanel {...props} minting={false} refundsAvailable />);
    expect(screen.getByRole("heading", { name: "Refunds are open" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect wallet to refund" })).toBeInTheDocument();
    expect(screen.queryByText(/Mint 10,000/)).toBeNull();
  });
  it("only offers the private mint when the experimental flag is on", () => {
    render(<MintPanel {...props} experimentalPrivate activator="0x9843c8DFC15025eA84A4031c49bde47769cD4aE3" />);
    expect(screen.getByText("Experimental")).toBeInTheDocument();
  });
});

describe("CreateForm", () => {
  const setup = () => render(<CreateForm factory="0x7C43fc097c1f3E0531B82Ded2b415321A78c91C4" launchFee={(20n * E).toString()} slotsLeft={20} existingSymbols={["MOTH"]} />);
  it("shows the exact cost", () => {
    setup();
    expect(screen.getByText("Total you pay now").nextSibling).toHaveTextContent("20 TAC + gas");
    expect(screen.getByText("Each mint, for everyone (fixed)").nextSibling).toHaveTextContent("0.25 + 0.0025 TAC");
    expect(screen.getByText("Into the pool at graduation").nextSibling).toHaveTextContent("262.5 TAC");
  });
  it("hard-blocks names the contract reserves: message, disabled submit, no tick-box", async () => {
    setup();
    for (const [field, value] of [["Name", "Tacit Token"], ["Name", "my tacforge coin"], ["Name", "OFFICIAL"], ["Ticker", "tac"]] as const) {
      await userEvent.clear(screen.getByLabelText("Name"));
      await userEvent.clear(screen.getByLabelText("Ticker"));
      await userEvent.type(screen.getByLabelText(field), value);
      expect(screen.getByRole("alert"), value).toHaveTextContent("Reserved: the contract will reject this.");
      expect(screen.queryByRole("checkbox"), value).toBeNull();
      expect(screen.getByRole("button", { name: "Reserved name or ticker" }), value).toBeDisabled();
    }
  });
  it("warns on a Tac1t lookalike and requires acknowledgement", async () => {
    setup();
    await userEvent.type(screen.getByLabelText("Name"), "Tac1t Inu");
    expect(screen.getByText(/reads as "Tacit"/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.queryByText(/Reserved: the contract will reject this/)).toBeNull();
  });
  it("warns on Cyrillic letters and a duplicate ticker", async () => {
    setup();
    await userEvent.type(screen.getByLabelText("Ticker"), "МОТН");
    expect(screen.getByText(/Cyrillic/)).toBeInTheDocument();
    expect(screen.getByText(/already exists/)).toBeInTheDocument();
  });
  it("offers no price choice: every launch costs the same", () => {
    setup();
    expect(screen.queryByLabelText(/Price per mint/)).toBeNull();
  });
});

describe("Treasury owner proof", () => {
  const A = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as `0x${string}`;
  it("accepts a Safe needing 2 or more signers", () => {
    const o = classifyOwner({ address: A(1), hasCode: true, threshold: 2n, owners: [A(2), A(3), A(4)], version: "1.4.1" });
    expect(o.ok).toBe(true);
    expect(ownerLine(o)).toBe("Safe multisig, 2 of 3 signers");
    const { container } = render(<OwnerWarning owner={o} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("warns about a single key", () => {
    render(<OwnerWarning owner={classifyOwner({ address: A(1), hasCode: false, threshold: null, owners: null, version: null })} />);
    expect(screen.getByRole("alert")).toHaveTextContent("controlled by a single key");
  });
  it("warns about a 1-of-N Safe and an unrecognised contract", () => {
    const { rerender } = render(<OwnerWarning owner={classifyOwner({ address: A(1), hasCode: true, threshold: 1n, owners: [A(2), A(3)], version: null })} />);
    expect(screen.getByRole("alert")).toHaveTextContent("needs only 1 of 2 signers");
    rerender(<OwnerWarning owner={classifyOwner({ address: A(1), hasCode: true, threshold: null, owners: null, version: null })} />);
    expect(screen.getByRole("alert")).toHaveTextContent("doesn't report signers");
  });
});

vi.mock("next/navigation", async (orig) => ({ ...(await orig<object>()), useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

describe("TradePanel: every state", () => {
  const base: TradePanelProps = {
    state: "trading", token: "0x0000000000000000000000000000000000000001", tokenAssetId: `0x${"11".repeat(32)}`, poolId: `0x${"22".repeat(32)}`, symbol: "KTTL",
    pool: { tacReserve: (2625n * E / 10n).toString(), tokenReserve: (10_500_000n * E).toString(), feeBps: 30 }, experimentalPrivate: false, tacitAppUrl: "https://tacit.finance",
  };
  it("before the sell-out: a compact panel, no form, says trading opens automatically", () => {
    render(<TradePanel {...base} state="before" pool={null} />);
    expect(screen.getByText("Trading opens automatically when this launch sells out.")).toBeInTheDocument();
    expect(screen.queryByLabelText("You pay (TAC)")).toBeNull();
    expect(screen.getByText(/TacForge takes 0% on trades/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Trading opens at sell-out" })).toBeDisabled();
  });
  it("graduation pending: says trading opens once graduation completes", () => {
    render(<TradePanel {...base} state="pending" pool={null} />);
    expect(screen.getByText("Trading opens once graduation completes.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Trading opens after graduation" })).toBeDisabled();
  });
  it("trading, no wallet: quotes from the pool and asks to connect; 0% TacForge fee and the pool's fee shown", async () => {
    render(<TradePanel {...base} />);
    await userEvent.click(screen.getByRole("button", { name: "1 TAC" }));
    expect(screen.getByLabelText("You pay (TAC)")).toHaveValue("1");
    expect(screen.getByText(/^39,7\d\d(\.\d+)? KTTL$/)).toBeInTheDocument();
    expect(screen.getByText("TacForge takes 0% on trades; only Tacit's AMM pool fee applies.")).toBeInTheDocument();
    expect(within(document.getElementById("trade-quote")!).getByText("0.30%")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect wallet to trade" })).toBeEnabled();
  });
  it("warns amber above 5% and red above 15%, where swapping needs the confirmation box", async () => {
    wallet.account = "0x0000000000000000000000000000000000000abc";
    wallet.readContract.mockImplementation(async ({ functionName }: { functionName: string }) => (functionName === "allowance" ? 1000n * E : functionName === "balanceOf" ? 1000n * E : [true, TAC_ASSET_ID, base.tokenAssetId, 2625n * 10n ** 7n, 10_500_000n * 10n ** 8n, 30, 0n]));
    render(<TradePanel {...base} />);
    const input = screen.getByLabelText("You pay (TAC)");
    await userEvent.type(input, "20");
    expect(await screen.findByText(/High price impact/)).toBeInTheDocument();
    await userEvent.clear(input);
    await userEvent.type(input, "80");
    expect(await screen.findByText(/Very high price impact/)).toBeInTheDocument();
    const swap = screen.getByRole("button", { name: "Swap TAC for KTTL" });
    expect(swap).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox", { name: /I understand/ }));
    expect(swap).toBeEnabled();
  });
  it("asks to approve the exact amount first when the allowance is short", async () => {
    wallet.account = "0x0000000000000000000000000000000000000abc";
    wallet.readContract.mockImplementation(async ({ functionName }: { functionName: string }) => (functionName === "allowance" ? 0n : functionName === "balanceOf" ? 100n * E : [true, TAC_ASSET_ID, base.tokenAssetId, 2625n * 10n ** 7n, 10_500_000n * 10n ** 8n, 30, 0n]));
    render(<TradePanel {...base} />);
    await userEvent.click(screen.getByRole("button", { name: "5 TAC" }));
    expect(await screen.findByRole("button", { name: "Approve 5 TAC" })).toBeInTheDocument();
    expect(screen.getByText(/approve exactly this amount/)).toBeInTheDocument();
  });
  it("preview: the swap button is disabled with 'Opens at launch'", () => {
    wallet.preview = true;
    render(<TradePanel {...base} />);
    const b = screen.getByRole("button", { name: "Swap TAC for KTTL" });
    expect(b).toHaveAttribute("aria-disabled", "true");
    expect(b).toHaveAccessibleDescription("Opens at launch");
  });
});

describe("MintPanel in preview", () => {
  it("mint and refund buttons are disabled with 'Opens at launch'", () => {
    wallet.preview = true;
    const p: MintPanelProps = { mint: "0x01", token: "0x02", symbol: "EX", price: (25n * 10n ** 16n).toString(), fee: (25n * 10n ** 14n).toString(), minted: 10, refundsOpen: false, refundsAvailable: false, minting: true, gasCostTac: "0", bounty: "0", experimentalPrivate: false, tacitAppUrl: "", activator: null };
    const { rerender } = render(<MintPanel {...p} />);
    expect(screen.getByRole("button", { name: "Mint 10,000 EX" })).toHaveAccessibleDescription("Opens at launch");
    rerender(<MintPanel {...p} minting={false} refundsAvailable refundsOpen />);
    expect(screen.getByRole("button", { name: "Refund your tokens" })).toHaveAttribute("aria-disabled", "true");
  });
});
