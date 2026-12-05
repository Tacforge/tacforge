# Phase 4: web app

Built on Tacit. Community project, not an official Tacit product. **Nothing deployed** (no site, no contracts).

`web/`: Next.js 16 (App Router, Cache Components), TypeScript, viem. Every number on the site is read from the chain
at request time; nothing is hard-coded or mocked. Wallets connect through EIP-6963 (or `window.ethereum`).

## Run it locally
```sh
cd web
pnpm dev:chain   # anvil fork of mainnet at block 26,560,000 (chain 31337), deploys TacForge, seeds 5 launches with real txs
pnpm dev         # http://localhost:3000, shows the LOCAL TEST DATA banner
```

## Tests
```sh
pnpm test        # 57 vitest: lookalikes, error translation, rug check, sorting, tx builders, contrast, components,
                 #   plus 5 against the local fork (mint, refund, swap, Tacit's real pool lock, vendored library encoding)
pnpm build && pnpm test:e2e   # 19 Playwright: every page at 1440 and 375, axe WCAG 2.1 AA, no sideways scroll, keyboard
```
Screenshots: `docs/phase4/screenshots/` (pages 01–08 at both widths, plus the board in dark mode).

## Notes
- The banner is hidden only when config says mainnet AND the RPC itself reports chain 1 AND a factory is set.
- Tacit's generic `TransferFromFailed` is shown as "This token can't enter Tacit's pool until it graduates." (tested on the real pool).
- Private mint and private swap appear only with `TACFORGE_EXPERIMENTAL_PRIVATE=1`, labelled Experimental. The recipe is
  encoded with Tacit's own dapp library (`web/src/vendor/tacit`, MIT); proofs and notes stay in Tacit's app.
- Image: a link (https:// or ipfs://) stored as metadata. Uploading needs a pinning service; out of scope.
- Placeholders: multisig signers, audit report link.
