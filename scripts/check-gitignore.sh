#!/usr/bin/env bash
# Fails if any path that must never be committed is NOT ignored by git.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
must_ignore=(
  "ref/tacit/README.md"
  ".env" ".env.local" ".env.mainnet" "services/relayer/.env"
  "contracts/broadcast/Deploy.s.sol/1/run-latest.json"
  "deployer.key" "relayer.pem" "keystore/deployer" "secrets/relayer.json" "my-mnemonic.txt"
  "contracts/out/x.json" "contracts/cache/x" "services/relayer/node_modules/x"
)
must_track=(".env.example" "services/relayer/.env.example")
fail=0
for p in "${must_ignore[@]}"; do
  if ! git check-ignore -q --no-index "$p"; then echo "NOT IGNORED (must be): $p"; fail=1; fi
done
for p in "${must_track[@]}"; do
  if git check-ignore -q --no-index "$p"; then echo "IGNORED (must be trackable): $p"; fail=1; fi
done
[ $fail -eq 0 ] && echo "gitignore check: ok"
exit $fail
