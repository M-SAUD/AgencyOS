import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const directory = new URL("../.secrets/", import.meta.url);
mkdirSync(directory, { recursive: true });
writeFileSync(new URL("account-mail.key", directory), randomBytes(32).toString("hex"), { flag: "wx", mode: 0o600 });
console.log("Created .secrets/account-mail.key");
