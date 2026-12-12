# quintus-cli

Post-quantum tools for Robinhood Chain, from [Quintus](https://quintus.cloud).

```sh
npx quintus-cli scan 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045
```

### Install

From npm:

```sh
npm install -g quintus-cli
```

From GitHub Packages, as [`@quintuscloud/quintus-cli`](https://github.com/quintuscloud/quintus/pkgs/npm/quintus-cli). GitHub's npm registry asks for a login even for public packages, so add a GitHub token with `read:packages` once:

```sh
npm login --scope=@quintuscloud --auth-type=legacy --registry=https://npm.pkg.github.com
npm install -g @quintuscloud/quintus-cli
```

Both are built from `cli/` in this repo by [`publish-cli`](../.github/workflows/publish-cli.yml); the same code, the same `quintus` command.

| Command | What it does | Network |
|---|---|---|
| `quintus scan <address>` | Is the address's public key already on-chain? EVM (Robinhood Chain, Ethereum, Base, Arbitrum) or Bitcoin (P2PKH, P2SH, P2WPKH, Taproot). | public RPC / blockstream.info |
| `quintus decode <calldata> [--to] [--value] [--from]` | Human-readable intent of a transaction, with drainer / unlimited-approval / foreign-recipient warnings. Exit code 2 on a danger finding. | none |
| `quintus verify <signed.json>` | Recomputes the digest of an intent exported from quintus.cloud and verifies its ML-DSA-65 (FIPS 204) signature. Exit code 1 if anything is off. | none |
| `quintus keygen [--passphrase <w>]` | New 24-word BIP-39 phrase and its ML-DSA-65 / SLH-DSA-SHA2-128s commitments. | none |
| `quintus derive [--passphrase <w>]` | Reads an existing phrase from stdin and prints its commitments. | none |

Add `--json` to any command for machine-readable output.

## Key derivation

24-word BIP-39 phrase + optional 25th word → 64-byte seed → HKDF-SHA512 (salt `quintus/pq-vault/v1`) → a 32-byte ML-DSA-65 seed and a 48-byte SLH-DSA-SHA2-128s seed. A different 25th word gives a completely separate vault (decoy / duress).

Signed intents bind chain id, vault, nonce, policy version, target, value and `keccak256(calldata)` under the context `QUINTUS_V1_TX`.

## Status

Phase 01, internally audited. The Quintus vault contract is not deployed yet, so signed intents cannot be executed on-chain. Keep `keygen` output offline and on paper.

MIT
