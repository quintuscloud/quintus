// End-to-end tests of the published binary (no mocks). Network tests run only with QUINTUS_NET=1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { deriveVault, signIntent } from "../dist/engine/keys.js";
import { mnemonicToSeed } from "@scure/bip39";
import { bytesToHex } from "viem";

const BIN = new URL("../bin/quintus.mjs", import.meta.url).pathname;
const run = (args, input) => spawnSync(process.execPath, [BIN, ...args], { input, encoding: "utf8" });
const VECTOR = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art";

test("BIP-39 official vector (24 words + passphrase TREZOR)", async () => {
  assert.equal(bytesToHex(await mnemonicToSeed(VECTOR, "TREZOR")), "0xbda85446c68413707090a52022edd26a1c9462295029f2e60cd7c4f2bbd3097170af7a4d73245cafa9c3cca8d561a7c3de6f5d4a10be8ed2a5e608d68f92fcc8");
});

test("derive is deterministic and the 25th word changes the vault", () => {
  const a = JSON.parse(run(["derive", "--json"], VECTOR).stdout), b = JSON.parse(run(["derive", "--json"], VECTOR).stdout);
  const d = JSON.parse(run(["derive", "--json", "--passphrase", "duress"], VECTOR).stdout);
  assert.equal(a.mlDsa65Commitment, b.mlDsa65Commitment);
  assert.notEqual(a.mlDsa65Commitment, d.mlDsa65Commitment);
  assert.equal(a.mlDsa65PublicKeyBytes, 1952);
});

test("derive rejects a bad checksum", () => {
  assert.equal(run(["derive"], VECTOR.replace(/art$/, "zoo")).status, 1);
});

test("keygen makes a valid 24-word phrase", () => {
  const k = JSON.parse(run(["keygen", "--json"]).stdout);
  assert.equal(k.phrase.split(" ").length, 24);
  assert.equal(JSON.parse(run(["derive", "--json"], k.phrase).stdout).mlDsa65Commitment, k.mlDsa65Commitment);
});

test("verify accepts a signed intent and rejects a tampered one", async () => {
  const v = await deriveVault(VECTOR, "");
  const tx = { chainId: 4663, vault: "0x0000000000000000000000000000000000000000", nonce: 0n, policyVersion: 1n, to: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", value: 0n, data: "0xa9059cbb0000000000000000000000008a9424745056eb399fd19a0ec26a14316684e2740000000000000000000000000000000000000000000000000000000005f5e100" };
  const s = signIntent(v, tx);
  const body = { format: "quintus-signed-intent/v1", chainId: 4663, vault: tx.vault, nonce: "0", policyVersion: "1", to: tx.to, value: "0", data: tx.data, digest: s.digest, algorithm: "ML-DSA-65", context: "QUINTUS_V1_TX", publicKey: bytesToHex(v.mlPublicKey), signature: s.signature };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quintus-")); const f = path.join(dir, "ok.json"), g = path.join(dir, "bad.json");
  fs.writeFileSync(f, JSON.stringify(body)); fs.writeFileSync(g, JSON.stringify({ ...body, to: "0x0000000000000000000000000000000000000001" }));
  const ok = run(["verify", f, "--json"]); assert.equal(ok.status, 0); assert.deepEqual([JSON.parse(ok.stdout).digestMatches, JSON.parse(ok.stdout).signatureValid], [true, true]);
  const bad = run(["verify", g, "--json"]); assert.equal(bad.status, 1); assert.equal(JSON.parse(bad.stdout).digestMatches, false);
});

test("decode flags an unlimited approval (exit 2)", () => {
  const r = run(["decode", "0x095ea7b30000000000000000000000008a9424745056eb399fd19a0ec26a14316684e274ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff", "--to", "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", "--json"]);
  assert.equal(r.status, 2); assert.match(JSON.parse(r.stdout).intent[0], /UNLIMITED USDG/);
});

test("scan rejects a non-address", () => { assert.equal(run(["scan", "hello"]).status, 1); });

test("scan reads live chains", { skip: process.env.QUINTUS_NET !== "1" }, () => {
  const r = JSON.parse(run(["scan", "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", "--json"]).stdout);
  assert.equal(r.verdict, "exposed");
});
