import assert from "node:assert/strict";
import { test } from "vitest";
import { isEnvFile, isSecretFile } from "./secretFiles";

test("isEnvFile: .env と .env.〇〇。見本は除く", () => {
  const names = [".env", ".env.local", ".env.example", ".env.local.sample", ".env.defaults", ".envrc", "env", "a.env"];
  assert.deepEqual(names.filter(isEnvFile), [".env", ".env.local"]);
});

test("isSecretFile: フォルダの中でも、ファイル名で見る", () => {
  const secret = ["app/.env", "certs/server.pem", "certs/server.KEY", ".ssh/id_rsa", "id_ed25519", ".npmrc", "home/.netrc"];
  assert.deepEqual(
    secret.filter((p) => !isSecretFile(p)),
    [],
  );
  assert.deepEqual(["src/a.ts", "app/.env.example", "id_rsa.pub", "keys.ts", ".env/readme.md"].filter(isSecretFile), []);
});
