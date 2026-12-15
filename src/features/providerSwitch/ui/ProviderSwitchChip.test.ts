import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { ProviderSwitchPreview } from "@shared/providerSwitch/types";
import { PROVIDER_BASE_CHAT_OPTIONS } from "@shared/settings/types";
import { setAskHost, type AskRequest } from "@/foundation/ui/kit/ask";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { confirmProviderSwitch, providerSwitchMenu } from "./ProviderSwitchChip";
import { storage } from "./storage";

installMemoryStorage();

function makePreview(patch: Partial<ProviderSwitchPreview> = {}): ProviderSwitchPreview {
  return {
    chat_id: 1,
    from: "claude",
    to: "codex",
    options: PROVIDER_BASE_CHAT_OPTIONS,
    queued_ids: [],
    paused: false,
    stops: [],
    busy_child_ids: [],
    last_event_id: null,
    workdir: "/repo",
    sandbox_enabled: true,
    edit_scope_enabled: true,
    confirmation: "0".repeat(64),
    ...patch,
  };
}

/** 確かめのダイアログに answer（null はキャンセル。真偽値はチェックの状態で実行）で答え、出た依頼を覚える */
function answerConfirm(reply: boolean | null): AskRequest[] {
  const asked: AskRequest[] = [];
  setAskHost((req) => {
    asked.push(req);
    if (req.kind === "confirm") req.resolve(reply !== null, (req.checks ?? []).map(() => reply === true), "");
  });
  onTestFinished(() => setAskHost(undefined));
  return asked;
}

test("Claude Code・Codex・Gemini は切り替えを選べ、作業中・アーカイブ中・切り替え中は選べない", () => {
  const menu = (provider: "claude" | "codex" | "gemini" | "cursor", state = { busy: false, switching: false }, archived = false) => providerSwitchMenu(makeChat(1, { provider, archived_at: archived ? "2026-11-18T00:00:00Z" : null }), [], state);
  assert.deepEqual(Object.keys(menu("claude")?.labels ?? {}), ["claude", "codex", "gemini"]);
  assert.equal(menu("codex")?.inactive, null);
  assert.equal(menu("gemini")?.inactive, null);
  assert.equal(menu("cursor"), null);
  assert.match(menu("claude", { busy: true, switching: false })?.inactive ?? "", /作業が終わってから/);
  assert.match(menu("claude", { busy: false, switching: true })?.inactive ?? "", /切り替え中/);
  assert.match(menu("codex", undefined, true)?.inactive ?? "", /アーカイブ済み/);
  // 状態が届いていない AI は理由付きで選べない（いまの AI は選べる）
  assert.equal(menu("claude")?.disabled.claude, undefined);
  assert.match(menu("claude")?.disabled.codex ?? "", /確認中/);
});

test("切り替え確認: 既定はダイアログと「次回以降表示しない」を出し、チェックせずに実行すれば設定はそのまま", async () => {
  writeSetting(storage.settings.confirmSwitch, true);
  const asked = answerConfirm(false);
  const ok = await confirmProviderSwitch(makePreview({ queued_ids: ["q1", "q2"], busy_child_ids: [10] }), "Codex");
  assert.equal(ok, true);
  assert.equal(asked.length, 1);
  const req = asked[0];
  assert.equal(req?.kind, "confirm");
  if (req?.kind === "confirm") {
    assert.equal(req.title, "Codex に切り替えますか？");
    assert.match(req.message ?? "", /Codex の権限モード:/);
    assert.match(req.message ?? "", /送信待ちの 2 件/);
    assert.match(req.message ?? "", /子チャット 1 件/);
    assert.deepEqual(
      req.checks?.map((c) => c.label),
      ["次回以降表示しない（設定の「チャット」で戻せます）"],
    );
  }
  assert.equal(readSetting(storage.settings.confirmSwitch), true);
});

test("切り替え確認: キャンセルなら false で、設定は変えない", async () => {
  writeSetting(storage.settings.confirmSwitch, true);
  answerConfirm(null);
  assert.equal(await confirmProviderSwitch(makePreview(), "Codex"), false);
  assert.equal(readSetting(storage.settings.confirmSwitch), true);
});

test("切り替え確認: 「次回以降表示しない」にチェックして実行すると以後は確認せず、設定を戻せば再び確認する", async () => {
  writeSetting(storage.settings.confirmSwitch, true);
  answerConfirm(true);
  assert.equal(await confirmProviderSwitch(makePreview(), "Codex"), true);
  assert.equal(readSetting(storage.settings.confirmSwitch), false);

  const skipped = answerConfirm(null);
  assert.equal(await confirmProviderSwitch(makePreview(), "Gemini"), true);
  assert.equal(skipped.length, 0);

  writeSetting(storage.settings.confirmSwitch, true);
  const reopened = answerConfirm(false);
  assert.equal(await confirmProviderSwitch(makePreview(), "Gemini"), true);
  assert.equal(reopened.length, 1);
});
