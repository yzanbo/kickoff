import assert from "node:assert/strict";
import { test } from "vitest";
import { makeAttachment } from "@shared/chat/testing";
import type { GitHubLink } from "@shared/chat/types";
import { startNoteNewChat } from "./noteChatStart";

const SAMPLE_ATTACHMENT = makeAttachment("att-1");
const SAMPLE_GITHUB: GitHubLink = { repo: "o/r", number: 42, kind: "issue" };

test("startNoteNewChat: プロジェクトのノートは確認なしで attachments・github を引き継いで開き true を返す", async () => {
  const opened: { projectId: number; text: string; attachments?: unknown[]; link?: GitHubLink | null }[] = [];
  let asked = 0;
  const ok = await startNoteNewChat(
    5,
    { text: "引用文", attachments: [SAMPLE_ATTACHMENT], github: SAMPLE_GITHUB },
    {
      isCommon: () => false,
      viewing: () => ({ id: 2, name: "alpha" }),
      ask: async () => {
        asked++;
        return null;
      },
      open: (projectId, place, seed) => {
        assert.deepEqual(place, { kind: "main" });
        opened.push({ projectId, text: seed.text, attachments: seed.attachments, link: seed.link });
      },
    },
  );
  assert.equal(ok, true);
  assert.equal(asked, 0);
  assert.deepEqual(opened, [{ projectId: 5, text: "引用文", attachments: [SAMPLE_ATTACHMENT], link: SAMPLE_GITHUB }]);
});

test("startNoteNewChat: 共通ノートでプロジェクト閲覧中はダイアログを出し、選択に応じて開く・キャンセル時は false で開かない", async () => {
  const opened: number[] = [];
  const baseDeps = {
    isCommon: () => true,
    viewing: () => ({ id: 2, name: "alpha" }),
    open: (projectId: number) => {
      opened.push(projectId);
    },
  };

  // 見ているプロジェクトを選ぶ
  assert.equal(
    await startNoteNewChat(1, { text: "共通から", attachments: [SAMPLE_ATTACHMENT] }, { ...baseDeps, ask: async () => ({ value: "viewing" as const, remember: false, checked: [] }) }),
    true,
  );
  // 共通を選ぶ
  assert.equal(
    await startNoteNewChat(1, { text: "共通から" }, { ...baseDeps, ask: async () => ({ value: "common" as const, remember: false, checked: [] }) }),
    true,
  );
  // キャンセル時は開かずに false
  assert.equal(await startNoteNewChat(1, { text: "共通から" }, { ...baseDeps, ask: async () => null }), false);
  assert.deepEqual(opened, [2, 1]);
});

test("startNoteNewChat: 共通ノートでもプロジェクトを見ていなければ確認なしで共通に開く", async () => {
  const opened: number[] = [];
  let asked = 0;
  const ok = await startNoteNewChat(
    1,
    { text: "共通のみ" },
    {
      isCommon: () => true,
      viewing: () => null,
      ask: async () => {
        asked++;
        return null;
      },
      open: (projectId) => {
        opened.push(projectId);
      },
    },
  );
  assert.equal(ok, true);
  assert.equal(asked, 0);
  assert.deepEqual(opened, [1]);
});
