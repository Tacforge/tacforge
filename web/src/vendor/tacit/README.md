# Vendored from Tacit

`confidential-router.js` is copied **unchanged** from `github.com/z0r0z/tacit`, at commit `f8af997f` (`dapp/confidential-router.js`).
It is MIT-licensed (see `LICENSE`, copyright © 2026 ross).

TacForge uses it to encode `ConfidentialRouter` exit recipes and to compute their escrow addresses for the experimental
private mint path, so it uses exactly the same encoding as Tacit's own dapp. Update it by copying the file again from
a newer Tacit commit, recording that commit here, and re-running `pnpm test`; `tests/tacit-vendor.test.ts` checks the
escrow address against the router on a local fork.
