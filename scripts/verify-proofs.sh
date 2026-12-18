#!/usr/bin/env bash
# Verify the Dafny proofs in formal/ and check formal/vectors.json is what the model prints.
#   --if-available   exit 0 with a notice when dafny is not installed (used by lefthook)
#   --write-vectors  regenerate formal/vectors.json instead of checking it
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${repo_root}"

if_available=0
write_vectors=0
for arg in "$@"; do
  case "${arg}" in
    --if-available) if_available=1 ;;
    --write-vectors) write_vectors=1 ;;
    *) echo "unknown argument: ${arg}" >&2; exit 2 ;;
  esac
done

if ! command -v dafny >/dev/null 2>&1; then
  if [[ "${if_available}" -eq 1 ]]; then
    echo "SKIP verify-proofs: dafny not installed"
    exit 0
  fi
  echo "FAIL verify-proofs: dafny not installed (https://dafny.org)" >&2
  exit 1
fi

dafny verify formal/subnet.dfy formal/ipv6.dfy formal/vectors.dfy

out_dir="$(mktemp -d "${TMPDIR:-/tmp}/visualsubnetcalc-proofs.XXXXXX")"
trap 'rm -rf "${out_dir}"' EXIT
# dafny run writes its translation next to the source, so run a copy in the temp dir.
cp formal/subnet.dfy formal/ipv6.dfy formal/vectors.dfy "${out_dir}/"
dafny run --no-verify --target py "${out_dir}/vectors.dfy" | sed -n '/^{/,$p' > "${out_dir}/vectors.json"

if [[ "${write_vectors}" -eq 1 ]]; then
  cp "${out_dir}/vectors.json" formal/vectors.json
  echo "OK   wrote formal/vectors.json"
elif ! diff -q formal/vectors.json "${out_dir}/vectors.json" >/dev/null; then
  echo "FAIL formal/vectors.json is stale; run: npm run verify-proofs -- --write-vectors" >&2
  exit 1
else
  echo "OK   proofs verified and formal/vectors.json matches the model"
fi
