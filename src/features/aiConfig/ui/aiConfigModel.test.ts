import assert from "node:assert/strict";
import { test } from "vitest";
import { deleteConfirmCopy, effectNoticeText, sharedWithLabel, symlinkLabel } from "./aiConfigModel";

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
