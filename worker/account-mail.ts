import { fromHex, toHex } from "./security";
import type { Bindings } from "./types";

type AccountMail = { to: string; subject: string; text: string };
const encoder = new TextEncoder();

export function accountMailEncryptionConfigured(env: Bindings) {
  return /^[0-9a-f]{64}$/i.test(env.ACCOUNT_MAIL_ENCRYPTION_KEY ?? "");
}

async function mailKey(env: Bindings, usage: "encrypt" | "decrypt") {
  if (!accountMailEncryptionConfigured(env)) throw new Error("account_mail_key_unavailable");
  return crypto.subtle.importKey("raw", Uint8Array.from(fromHex(env.ACCOUNT_MAIL_ENCRYPTION_KEY!)), "AES-GCM", false, [usage]);
}

export async function sealAccountMail(env: Bindings, eventKey: string, mail: AccountMail) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(eventKey) },
    await mailKey(env, "encrypt"), encoder.encode(JSON.stringify(mail)),
  );
  return JSON.stringify({ sealed: 1, iv: toHex(iv), ciphertext: toHex(new Uint8Array(ciphertext)) });
}

export async function openAccountMail(env: Bindings, eventKey: string, payload: string): Promise<AccountMail> {
  const mail = JSON.parse(payload);
  // Existing queued messages and local previews use the original format until they expire.
  if (mail.sealed === undefined) return mail;
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Uint8Array.from(fromHex(mail.iv)), additionalData: encoder.encode(eventKey) },
    await mailKey(env, "decrypt"), Uint8Array.from(fromHex(mail.ciphertext)),
  );
  return JSON.parse(new TextDecoder().decode(plain));
}
