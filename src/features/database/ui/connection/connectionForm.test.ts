import assert from "node:assert/strict";
import { test } from "vitest";
import { formOf, isFormWritten, secretOf, testResultText } from "./connectionForm";

test("isFormWritten: 開いたとき・元に戻したときは書いていない。欄でも、入れ子の欄（SSH・準備）でも変えたら書きかけ", () => {
  const initial = formOf(null);
  assert.equal(isFormWritten({ ...initial, name: "" }, initial), false);
  assert.equal(isFormWritten({ ...initial, name: "開発の DB" }, initial), true);
  assert.equal(isFormWritten({ ...initial, ssh: { ...initial.ssh, host: "bastion" } }, initial), true);
  assert.equal(isFormWritten({ ...initial, prep: { ...initial.prep, on: true } }, initial), true);});

test("testResultText: つながった（バージョン・SSL・時間）・SQLite は SSL を出さない・失敗は時間を後ろに", () => {
  assert.equal(testResultText({ ok: true, server_version: "PostgreSQL 16.4", error: null, duration_ms: 1234 }, "verify"), "つながりました（PostgreSQL 16.4 · SSL（証明書も確かめる） · 1,234 ms）");
  assert.equal(testResultText({ ok: true, server_version: null, error: null, duration_ms: 3 }, "off"), "つながりました（バージョンは不明 · SSL なし · 3 ms）");
  assert.equal(testResultText({ ok: true, server_version: "SQLite 3.50", error: null, duration_ms: 1 }, null), "つながりました（SQLite 3.50 · 1 ms）");
  assert.equal(testResultText({ ok: false, server_version: null, error: "timeout", duration_ms: 10000 }, "require"), "つながりません: timeout（10,000 ms）");
  assert.equal(testResultText({ ok: false, server_version: null, error: "名前がありません", duration_ms: null }, null), "つながりません: 名前がありません");
});

test("secretOf: 消すなら null・書いたらその値・編集で空なら省く・新しく作るなら null", () => {
  assert.equal(secretOf("pw", true, true), null);
  assert.equal(secretOf("pw", false, false), "pw");
  assert.equal(secretOf("", false, true), undefined);
  assert.equal(secretOf("", false, false), null);
});
