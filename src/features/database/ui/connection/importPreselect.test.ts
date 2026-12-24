import assert from "node:assert/strict";
import { test } from "vitest";
import type { DbImportCandidate } from "@shared/database/types";
import { firstChoiceOf, isImportWritten, withPreselect } from "./importPreselect";

const candidate = (key: string, patch: Partial<DbImportCandidate> = {}): DbImportCandidate => ({
  key,
  name: key,
  engine: "postgres",
  environment: "local",
  host: "localhost",
  port: 5432,
  database: "app",
  username: "app",
  file_path: null,
  ssl: null,
  source: "compose",
  origin: key,
  note: null,
  has_password: true,
  existing_id: null,
  ...patch,
});

test("withPreselect: 同じ DB の案をその位置で置き換え、同じサーバーでも DB の名前が違う案は残す", () => {
  const list = [candidate("env", { source: "env", host: "127.0.0.1", database: "app_test" }), candidate("compose:compose.yaml:db"), candidate("file", { engine: "sqlite", host: null, port: null })];
  const docker = candidate("docker:db:/repo|app|compose.yaml");
  assert.deepEqual(
    withPreselect(list, docker).map((c) => c.key),
    ["env", "docker:db:/repo|app|compose.yaml", "file"],
  );
});

test("withPreselect: 同じ DB の案がなければ（別のポートのワークツリーの db）最後に足す", () => {
  const list = [candidate("compose:compose.yaml:db")];
  const docker = candidate("docker:db:/wt|app-x|compose.yaml", { port: 5433, name: "app（feat-x）" });
  assert.deepEqual(
    withPreselect(list, docker).map((c) => c.key),
    ["compose:compose.yaml:db", "docker:db:/wt|app-x|compose.yaml"],
  );
});

test("firstChoiceOf: 登録していない案を選んだ形で始める。Docker の画面からなら、登録済みでもその DB の案だけ", () => {
  const fresh = candidate("fresh");
  const registered = candidate("registered", { existing_id: 3 });
  assert.deepEqual([fresh, registered].map((c) => firstChoiceOf(c, null).on), [true, false]);
  assert.deepEqual([fresh, registered].map((c) => firstChoiceOf(c, registered).on), [false, true]);
});

test("isImportWritten: 初めの選びのままなら書いていない。取り込むか・名前・環境のどれかを変えたら書きかけ", () => {
  const list = [candidate("a"), candidate("b", { existing_id: 3 })];
  const first = { a: firstChoiceOf(list[0], null), b: firstChoiceOf(list[1], null) };
  assert.equal(isImportWritten(list, {}, null), false);
  assert.equal(isImportWritten(list, first, null), false);
  assert.equal(isImportWritten(list, { ...first, b: { ...first.b, on: true } }, null), true);
  assert.equal(isImportWritten(list, { ...first, a: { ...first.a, name: "開発" } }, null), true);
  assert.equal(isImportWritten(list, { ...first, a: { ...first.a, environment: "production" } }, null), true);
});
