// API のテスト: いまのショートカットの一覧の知らせ（AI の list_shortcuts が読む。共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { makeShortcutRow } from "@shared/settings/testing";
import { SHORTCUT_REPORT_MAX_ROWS } from "@shared/settings/shortcuts";
import { setup } from "@/app/core/testing/testServer";

test("ショートカットの知らせ: 一覧を受けて 204。形が違う・長すぎる・多すぎる一覧は 400", async () => {
  const { api, call } = setup({ features: ["settings"] });
  assert.equal((await api("PUT /api/shortcuts", { body: { rows: [makeShortcutRow(), makeShortcutRow({ changed: true, default_keys: ["⌘T"] })] } })).status, 204);
  // 空の一覧も受ける（全部の項目を外した画面はないが、形としては正しい）
  assert.equal((await api("PUT /api/shortcuts", { body: { rows: [] } })).status, 204);
  assert.equal((await call("PUT", "/api/shortcuts", {})).status, 400);
  assert.equal((await call("PUT", "/api/shortcuts", { rows: [{ ...makeShortcutRow(), changed: "yes" }] })).status, 400);
  assert.equal((await call("PUT", "/api/shortcuts", { rows: [makeShortcutRow({ title: "あ".repeat(201) })] })).status, 400);
  const tooMany = Array.from({ length: SHORTCUT_REPORT_MAX_ROWS + 1 }, () => makeShortcutRow());
  assert.equal((await call("PUT", "/api/shortcuts", { rows: tooMany })).status, 400);
});
