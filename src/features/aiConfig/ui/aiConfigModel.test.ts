import assert from "node:assert/strict";
import { test } from "vitest";
import type { AiConfigFileContent } from "@shared/aiConfig/types";
import { afterSave, canCreateEntry, deleteConfirmCopy, effectNoticeText, sharedWithLabel, shouldReloadOnChatEvent, symlinkLabel } from "./aiConfigModel";

test("effectNoticeText: いつ効くかの文言と、作業中のチャット数の添え書き", () => {
  assert.equal(effectNoticeText("next_send", 0), "次に送るときから効きます");
  assert.ok(effectNoticeText("next_send", 2).includes("作業中のチャット 2 件"));
  assert.ok(effectNoticeText("new_chat_maybe", 0).includes("新しいチャットから効くことがあります"));
});

test("deleteConfirmCopy: リンク・すべてのプロジェクト・このプロジェクト・リンク参照元で確かめ文を出し分ける", () => {
  const link = deleteConfirmCopy(
    {
      display_path: "~/.claude/CLAUDE.md",
      scope: "user",
      symlink: { target: "/home/.config/agents/AGENTS.md", display_target: "~/.config/agents/AGENTS.md", broken: false, is_global_all: true },
    },
    [],
  );
  assert.ok(link.message.includes("リンクだけを消します"));

  const globalAll = deleteConfirmCopy({ display_path: "~/.config/agents/AGENTS.md", scope: "user", symlink: null }, ["claude", "codex"]);
  assert.ok(globalAll.message.includes("Claude Code・Codex がこのファイルを読んでいます"));
  assert.ok(globalAll.message.includes("30 日まで戻せます"));

  const proj = deleteConfirmCopy({ display_path: ".claude/settings.json", scope: "project", symlink: null }, []);
  assert.ok(proj.message.includes("ゴミ箱"));
});

test("sharedWithLabel と symlinkLabel", () => {
  assert.equal(sharedWithLabel([]), null);
  assert.equal(sharedWithLabel(["codex", "gemini"]), "Codex・Gemini（Antigravity） も読む");
  assert.equal(
    symlinkLabel({ target: "/x", display_target: "~/.config/agents/AGENTS.md", broken: false, is_global_all: true }),
    "→ すべての AI のファイル",
  );
});

test("shouldReloadOnChatEvent: 自プロジェクトの chat と tool_result だけ一覧再読込を許可する", () => {
  assert.equal(shouldReloadOnChatEvent(10, { type: "chat", chat: { project_id: 10 } } as never), true);
  assert.equal(shouldReloadOnChatEvent(10, { type: "chat", chat: { project_id: 20 } } as never), false);
  assert.equal(
    shouldReloadOnChatEvent(10, { type: "chat_event", project_id: 10, event: { type: "tool_result" } } as never),
    true,
  );
  assert.equal(shouldReloadOnChatEvent(10, { type: "chat_event", project_id: 10, event: { type: "text" } } as never), false);
  assert.equal(
    shouldReloadOnChatEvent(10, { type: "chat_event", project_id: 20, event: { type: "tool_result" } } as never),
    false,
  );
});

test("canCreateEntry: 削除済み「その他」はリンク記憶があるときだけ作れ、通常削除は作れない", () => {
  const base = { exists: false, read_only: false, deleted_restorable: false, remembered_link_target: null, symlink: null };
  assert.equal(canCreateEntry(base), true);
  assert.equal(canCreateEntry({ ...base, deleted_restorable: true }), false);
  assert.equal(canCreateEntry({ ...base, deleted_restorable: true, remembered_link_target: "~/.config/agents/AGENTS.md" }), true);
  assert.equal(
    canCreateEntry({ ...base, exists: true, symlink: { target: "/x", display_target: "~/x", broken: true, is_global_all: false } }),
    true,
  );
  assert.equal(canCreateEntry({ ...base, read_only: true }), false);
});

test("afterSave: 保存している間に書き足した文は残す。ほかの変更と合わせた保存なら、もう一度合わせられるように送った文を元にする", () => {
  const prev = { path: "/p/settings.json", content: "元", hash: "h1" } as AiConfigFileContent;
  const saved = { content: "送った", hash: "h2", effect: "next_send", busy_chats: 0 } as const;
  const same = afterSave(prev, "送った", "送った", saved);
  assert.deepEqual([same.file.content, same.file.hash, same.draft, same.remount], ["送った", "h2", "送った", false]);
  const typed = afterSave(prev, "送った", "送った＋", saved);
  assert.deepEqual([typed.file.content, typed.file.hash, typed.draft, typed.remount], ["送った", "h2", "送った＋", false]);
  const merged = { ...saved, content: "合わせた" };
  assert.equal(afterSave(prev, "送った", "送った", merged).remount, true);
  const both = afterSave(prev, "送った", "送った＋", merged);
  assert.deepEqual([both.file.content, both.file.hash, both.draft, both.remount], ["送った", "h1", "送った＋", false]);
});
