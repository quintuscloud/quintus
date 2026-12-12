<p align="center"><img src=".github/assets/banner.jpg" alt="Quintus: a classical temple on a post-quantum lattice"></p>
<p align="center"><img src=".github/assets/mark.png" width="88" alt="Quintus"></p>
<h1 align="center">Quintus</h1>
<p align="center">Post-quantum security for Robinhood Chain. Start with the keys.</p>
<p align="center">
  <a href="https://x.com/quintusvault"><img src="https://img.shields.io/badge/X-@quintusvault-111?logo=x" alt="X @quintusvault"></a>
  <a href="https://github.com/quintuscloud/quintus/pkgs/npm/quintus-cli"><img src="https://img.shields.io/badge/quintus--cli-0.1.0-c9a14a" alt="quintus-cli 0.1.0"></a>
  <img src="https://img.shields.io/badge/ML--DSA--65%20%C2%B7%20SLH--DSA--128s-NIST%20FIPS%20204%2F205-111" alt="NIST FIPS 204, 205">
  <img src="https://img.shields.io/badge/Robinhood%20Chain-4663-111" alt="Robinhood Chain 4663">
</p>
<p align="center"><a href="https://quintus.cloud">quintus.cloud</a> · <a href="https://x.com/quintusvault">X @quintusvault</a> · <a href="https://github.com/quintuscloud/quintus/pkgs/npm/quintus-cli">quintus-cli</a></p>

Every wallet that has ever sent a transaction has published its ECDSA public key. A large enough quantum computer turns that public key back into the private key. Quintus is built in layers, starting with the part that matters first: the keys.

| Folder | What it is | Tests |
|---|---|---|
| `lib/engine/` | The Phase 01 engine. `keys.ts`: 24-word BIP-39 + optional 25th word → HKDF-SHA512 → ML-DSA-65 (FIPS 204) signing key and SLH-DSA-SHA2-128s (FIPS 205) recovery key, domain-separated intent digests. `decoder.ts`: offline calldata decoder (ERC-20, Permit/Permit2, NFT approvals, Uniswap V2/V3 and Universal Router, multicall) with drainer warnings. `scanner.ts`: public-key exposure across Robinhood Chain, Ethereum, Base, Arbitrum and Bitcoin. | `cd cli && npm test` |
| `app/`, `components/` | The web app at [quintus.cloud](https://quintus.cloud) (Next.js). Keys are derived and held in the browser tab only; the scanner goes through `/api/scan`. | `npm run typecheck && npm run build` |
| `cli/` | [`quintus-cli`](https://www.npmjs.com/package/quintus-cli): the same engine on the command line (`scan`, `decode`, `verify`, `keygen`, `derive`). | 8 tests incl. the official BIP-39 vector |

## Try it

```sh
npx quintus-cli scan <your address>          # is your public key already on-chain?
npx quintus-cli decode 0x095ea7b3…           # what does this transaction really do?
npx quintus-cli verify quintus-signed-….json # check a signature exported from quintus.cloud
```

The CLI is also on GitHub Packages as [`@quintuscloud/quintus-cli`](https://github.com/quintuscloud/quintus/pkgs/npm/quintus-cli). See [`cli/README.md`](cli/README.md#install).

## Signed intents

```
digest = keccak256(abi.encode(keccak256("QUINTUS_V1_TX"), chainId, vault, nonce, policyVersion, to, value, keccak256(data)))
signature = ML-DSA-65.sign(digest, context = "QUINTUS_V1_TX")   // 3,309 bytes
```

Key rotation is signed by the SLH-DSA recovery key over `keccak256(abi.encode(keccak256("QUINTUS_V1_ROTATE"), vault, newMlDsaCommitment, policyVersion))`.

## Roadmap

1. **Phase 01, Quantum Core** (this repo): offline PQ keys, decoder, exposure scanner. Next: the vault contract on Robinhood Chain (`rotatePQKey`, SLH-DSA recovery, duress lockdown, operator hook).
2. **Phase 02, Guardian**: a scoped agent key with a contract-enforced daily cap and a pre-signed escape route. Never the master key.
3. **Phase 03, MCP**: Quintus tools inside Claude Code, Cursor and other MCP clients. BYOK for everyone; hosted AI for $QNTS holders (500K → Pro, 2M → Sovereign). No subscriptions.

No MCP package is published yet. Don't install anything that claims to be one until it is announced on quintus.cloud.

## Run the web app

```sh
npm install
npm run dev     # http://localhost:3000
```

## Status

Internally audited. The Phase 01 engine was reviewed in-house: key derivation checked against the official BIP-39 test vector, ML-DSA-65 signatures re-verified outside the browser, the decoder run against real Permit2, Universal Router and multicall transactions, and every scanner chain checked live. CI runs the tests on every push. The vault contract is not deployed yet, so signed intents cannot be executed on-chain. An external audit comes before the vault goes live.

MIT
