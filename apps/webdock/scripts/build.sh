#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
arch="${1:-amd64}"
case "$arch" in amd64) platform=x86;; arm64) platform=arm;; *) echo 'Use amd64 or arm64' >&2; exit 1;; esac
if [ "$#" -gt 0 ]; then shift; fi
command -v fnpack >/dev/null || { echo 'Install official fnpack first' >&2; exit 1; }
root="$PWD"; mkdir -p "$root/dist"; stage="$(mktemp -d)"; trap 'rm -rf -- "$stage"' EXIT
version="$(sed -n 's/^version=//p' package/manifest)"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo 'Invalid manifest version' >&2; exit 1; }
if [[ "${GITHUB_REF:-}" == refs/tags/webdock-v* && "$GITHUB_REF" != "refs/tags/webdock-v$version" ]]; then echo 'Tag must match manifest version' >&2; exit 1; fi
(cd "$stage" && fnpack create webdock)
cp -a package/. "$stage/webdock/"
sed -i "s/^platform=.*/platform=$platform/" "$stage/webdock/manifest"
CGO_ENABLED=0 GOOS=linux GOARCH="$arch" go build -trimpath -ldflags='-s -w' -o "$stage/webdock/app/webdock" .
chmod +x "$stage/webdock/app/webdock" "$stage/webdock/cmd/"*
cp "$stage/webdock/app/webdock" "$root/dist/webdock-$version-linux-$arch"
(cd "$stage/webdock" && fnpack build "$@")
shopt -s nullglob
files=("$stage/webdock/"*.fpk); ((${#files[@]}==1)) || { echo 'Expected one FPK; inspect fnpack version/output' >&2; exit 1; }
test -s "${files[0]}"
cp "${files[0]}" "$root/dist/webdock-$version-$arch.fpk"
