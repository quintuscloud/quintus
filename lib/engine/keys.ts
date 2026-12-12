// Quintus offline PQ key engine (Phase 01).
// 24-word BIP-39 phrase + optional 25th word -> 64-byte BIP-39 seed ->
// HKDF-SHA512 split into an ML-DSA-65 (FIPS 204) signing key and an
// SLH-DSA-SHA2-128s (FIPS 205) recovery key. Runs entirely in the browser:
// nothing here touches the network or storage.
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_128s } from "@noble/post-quantum/slh-dsa.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha512 } from "@noble/hashes/sha2.js";
import { generateMnemonic, mnemonicToSeed, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { bytesToHex, encodeAbiParameters, keccak256, toBytes, type Hex } from "viem";

export const DERIVATION = "quintus/pq-vault/v1";
export const SIGN_CONTEXT = "QUINTUS_V1_TX";
const enc = new TextEncoder();

export type PQVault = {
  mlPublicKey: Uint8Array;
  mlSecretKey: Uint8Array;
  slhPublicKey: Uint8Array;
  slhSecretKey: Uint8Array;
  /** keccak256(ML-DSA-65 public key) — the 32-byte commitment a vault contract stores. */
  mlCommitment: Hex;
  /** keccak256(SLH-DSA public key) — the cold recovery commitment. */
  slhCommitment: Hex;
  /** Short human fingerprint so the user can tell vaults (main vs duress) apart. */
  fingerprint: string;
};

export const newPhrase = () => generateMnemonic(wordlist, 256);
export const isValidPhrase = (p: string) => validateMnemonic(normalize(p), wordlist);
export const normalize = (p: string) => p.trim().toLowerCase().split(/\s+/).join(" ");

export async function deriveVault(phrase: string, passphrase = ""): Promise<PQVault> {
  const seed = await mnemonicToSeed(normalize(phrase), passphrase);
  const salt = enc.encode(DERIVATION);
  const mlSeed = hkdf(sha512, seed, salt, enc.encode("ML-DSA-65"), 32);
  const slhSeed = hkdf(sha512, seed, salt, enc.encode("SLH-DSA-SHA2-128s"), 48);
  const ml = ml_dsa65.keygen(mlSeed);
  const slh = slh_dsa_sha2_128s.keygen(slhSeed);
  seed.fill(0); mlSeed.fill(0); slhSeed.fill(0);
  const mlCommitment = keccak256(ml.publicKey);
  const slhCommitment = keccak256(slh.publicKey);
  return {
    mlPublicKey: ml.publicKey, mlSecretKey: ml.secretKey,
    slhPublicKey: slh.publicKey, slhSecretKey: slh.secretKey,
    mlCommitment, slhCommitment,
    fingerprint: keccak256(toBytes(mlCommitment + slhCommitment.slice(2))).slice(2, 10).toUpperCase(),
  };
}

export function wipe(v: PQVault | null) { v?.mlSecretKey.fill(0); v?.slhSecretKey.fill(0); }

export type TxIntent = { chainId: number; vault: Hex; nonce: bigint; policyVersion: bigint; to: Hex; value: bigint; data: Hex };

/** Domain-separated digest a Phase 01 vault contract would recompute before verifying. */
export function intentDigest(t: TxIntent): Hex {
  return keccak256(encodeAbiParameters(
    [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "bytes32" }],
    [keccak256(toBytes(SIGN_CONTEXT)), BigInt(t.chainId), t.vault, t.nonce, t.policyVersion, t.to, t.value, keccak256(t.data)],
  ));
}

export function signIntent(v: PQVault, t: TxIntent) {
  const digest = intentDigest(t);
  const msg = toBytes(digest);
  const signature = ml_dsa65.sign(msg, v.mlSecretKey, { context: enc.encode(SIGN_CONTEXT) });
  const verified = ml_dsa65.verify(signature, msg, v.mlPublicKey, { context: enc.encode(SIGN_CONTEXT) });
  return { digest, signature: bytesToHex(signature), signatureBytes: signature.length, verified };
}

/** Recovery path: SLH-DSA signs a key-rotation message (new ML-DSA commitment). Slow (~0.3–1 s). */
export function signRotation(v: PQVault, vault: Hex, newCommitment: Hex, policyVersion: bigint) {
  const digest = keccak256(encodeAbiParameters(
    [{ type: "bytes32" }, { type: "address" }, { type: "bytes32" }, { type: "uint256" }],
    [keccak256(toBytes("QUINTUS_V1_ROTATE")), vault, newCommitment, policyVersion],
  ));
  const signature = slh_dsa_sha2_128s.sign(toBytes(digest), v.slhSecretKey);
  return { digest, signatureBytes: signature.length, verified: slh_dsa_sha2_128s.verify(signature, toBytes(digest), v.slhPublicKey) };
}

export const short = (h: string, a = 6, b = 4) => (h.length > a + b + 2 ? `${h.slice(0, a + 2)}…${h.slice(-b)}` : h);
