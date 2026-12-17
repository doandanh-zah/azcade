# programs/azcade

Local Anchor scaffold for [#12](https://github.com/doandanh-zah/azcade/issues/12).
The [implementation gate](../../docs/ONCHAIN.md) allows a local build and smoke
tests only. The public ID in `src/lib.rs` is a build fixture. No deployed
program, business instructions, account layouts or PDA seeds exist here.
Keep wallets unconfigured. The CLI requires a provider section, so Anchor.toml
uses devnet and a deliberately nonexistent wallet path.

## Local checks

Use an isolated shell on the external SSD. Put Anchor CLI 1.0.2, Solana CLI
3.1.10 (Agave, platform-tools v1.52) and Rust 1.89.0 stable with rustfmt and
clippy on PATH. The Anchor IDL generator also invokes `cargo +stable`.
Use an SSD-only HOME, TMPDIR, CARGO_HOME and RUSTUP_HOME, without changing
global defaults. Keep Cargo's target directory local to this package.

From this folder run the following in a fresh shell with that environment.
The SBF tool generates a disposable program keypair alongside the binary.
Route that final output to a new private directory outside the checkout on the
same SSD. This procedure works without the original local program keypair.

```sh
set -eu
test -d "${AZCADE_SSD_ROOT:?Mount the external SSD first}"
cargo fmt --check
cargo build --locked
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
umask 077
out="$(mktemp -d "$AZCADE_SSD_ROOT/azcade-sbf.XXXXXXXX")"
cargo build-sbf --sbf-out-dir "$out" -- --locked
test -s "$out/azcade.so"
mkdir -p target/idl
anchor idl build -o target/idl/azcade.json -- --locked
python3 - <<'PY'
import json, pathlib, re
idl = json.loads(pathlib.Path("target/idl/azcade.json").read_text())
source = pathlib.Path("src/lib.rs").read_text()
address = re.search(r'declare_id!\("([^"]+)"\)', source)
assert address and idl["address"] == address[1]
assert idl["metadata"]["name"] == "azcade"
assert idl["instructions"] == []
PY
```

A full `anchor build` also checks the local public ID against the program
keypair it expects under `target/deploy`. Run it only in a prepared workspace
where that directory points outside the checkout on the SSD and contains the
matching local build keypair. Keep all keypairs private. A clean checkout uses
the independent SBF and IDL commands above. Never sync a random key into the
source, disable ID checks, or use this identity for deployment.

The host tests check declared identity, reject mismatched identity before
dispatch and reject unknown instructions. They require no RPC or validator.
The library target supports integration tests alongside the SBF cdylib, which
elicits a dual-crate-type LTO warning. The macOS arm64 Agave 3.1.10 package
also shipped an empty `syscalls.txt` in this run. The SBF checker warned about
`sol_log_`, `sol_panic_`, `abort`, `sol_memcpy_` and `sol_log_pubkey`.
[Agave registers these symbols](https://github.com/anza-xyz/agave/blob/v3.1.10/syscalls/src/lib.rs#L323-L402).
Investigate any differences and require actual runtime and devnet evidence
before activation.

## Future implementation rules

- [ONCHAIN.md](../../docs/ONCHAIN.md) first, code second. Same PR for approved behavior changes.
- Checked math only, no `unwrap()` or `expect()` in program code.
- PDA seeds are final once deployed to devnet with real users.
- Every instruction needs a happy path and at least one failure test, including signer and account checks.
- Devnet only. No keypairs in the repo.
