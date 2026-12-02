import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const privateDirectory = new URL("../.secrets/", import.meta.url);
mkdirSync(privateDirectory, { recursive: true });
const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
writeFileSync(
  new URL("push-vapid.jwk", privateDirectory),
  JSON.stringify(privateKey.export({ format: "jwk" })),
  { flag: "wx", mode: 0o600 },
);
console.log("Created .secrets/push-vapid.jwk");
