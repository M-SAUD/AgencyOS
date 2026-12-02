import { constantTimeEqual, fromHex, randomToken, sha256, toHex } from "./security";
import type { Bindings } from "./types";

export type StaffFactor = { generation: string; sealed_secret: string };

const base32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function encodeAuthenticatorSecret(bytes: Uint8Array) {
  let encoded = "", buffer = 0, bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      encoded += base32[(buffer >>> bits) & 31];
    }
  }
  if (bits) encoded += base32[(buffer << (5 - bits)) & 31];
  return encoded;
}

export function mfaConfigured(env: Bindings) {
  return /^[a-f0-9]{64}$/i.test(env.MFA_ENCRYPTION_KEY ?? "");
}

async function encryptionKey(env: Bindings, usage: KeyUsage) {
  if (!mfaConfigured(env)) throw new Error("MFA encryption key unavailable");
  return crypto.subtle.importKey("raw", Uint8Array.from(fromHex(env.MFA_ENCRYPTION_KEY!)), "AES-GCM", false, [usage]);
}

export async function sealAuthenticatorSecret(env: Bindings, userId: string, secret: Uint8Array<ArrayBuffer>) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(userId) },
    await encryptionKey(env, "encrypt"), secret,
  );
  return toHex(iv) + ":" + toHex(new Uint8Array(sealed));
}

export async function matchAuthenticatorStep(env: Bindings, userId: string, factor: StaffFactor, code: string) {
  if (!/^\d{6}$/.test(code)) return null;
  const [iv, ciphertext] = factor.sealed_secret.split(":");
  if (!iv || !ciphertext) throw new Error("Invalid stored MFA enrollment");
  const secret = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Uint8Array.from(fromHex(iv)), additionalData: new TextEncoder().encode(userId) },
    await encryptionKey(env, "decrypt"), Uint8Array.from(fromHex(ciphertext)),
  );
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const current = Math.floor(Date.now() / 30_000);
  for (const step of [current, current - 1, current + 1]) {
    const counter = new DataView(new ArrayBuffer(8));
    counter.setBigUint64(0, BigInt(step));
    const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
    const offset = digest[digest.length - 1]! & 15;
    const value = (new DataView(digest.buffer).getUint32(offset) & 0x7fffffff) % 1_000_000;
    if (constantTimeEqual(String(value).padStart(6, "0"), code)) return step;
  }
  return null;
}

export async function consumeStaffFactor(env: Bindings, userId: string, factor: StaffFactor, code: string) {
  if (/^[A-Za-z0-9_-]{16}$/.test(code)) {
    const hash = await sha256(code);
    const result = await env.DB.prepare(`
      DELETE FROM staff_mfa_recovery_codes WHERE user_id=? AND code_hash=?
      AND EXISTS(SELECT 1 FROM staff_mfa WHERE user_id=? AND generation=? AND verified_at IS NOT NULL)
    `).bind(userId, hash, userId, factor.generation).run();
    return result.meta.changes === 1;
  }
  const step = await matchAuthenticatorStep(env, userId, factor, code);
  if (step === null) return false;
  const result = await env.DB.prepare(`
    UPDATE staff_mfa SET last_step=? WHERE user_id=? AND generation=? AND verified_at IS NOT NULL AND last_step<?
  `).bind(step, userId, factor.generation, step).run();
  return result.meta.changes === 1;
}

export async function generateRecoveryCodes() {
  const codes = Array.from({ length: 8 }, () => randomToken(12));
  return { codes, hashes: await Promise.all(codes.map(sha256)) };
}
