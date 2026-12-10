import assert from "node:assert/strict";
import { test } from "vitest";
import { makeInboxItem } from "@shared/tasks/testing";
import type { InboxEvent } from "@shared/tasks/types";
import { inboxEventLine, inboxRowTip } from "./inboxRowModel";

/** 時刻の書き方の代わり（月日と時刻だけ） */
const at = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))} ${iso.slice(11, 16)}`;

const added = (actor: InboxEvent["actor"], path: string, created_at = "2026-12-10T16:43:00.000Z"): InboxEvent => ({ id: 1, actor, created_at, detail: { kind: "added", path } });
const moved = (actor: InboxEvent["actor"], from: string, to: string, created_at = "2026-12-10T16:50:00.000Z"): InboxEvent => ({ id: 2, actor, created_at, detail: { kind: "moved", from, to } });

test("記録の 1 行: 誰が・いつ・何をしたか（AI は「が」の前を空ける）", () => {
  assert.equal(inboxEventLine(added("ai", "通知の音を選べる.md"), at), "AI が 12/10 16:43 に入れた");
  assert.equal(inboxEventLine(added("user", "アイデア/案.md"), at), "人が 12/10 16:43 に入れた");
  assert.equal(inboxEventLine(moved("user", "a.md", "b.md"), at), "人が 12/10 16:50 に名前を「a」から「b」に変えた");
  assert.equal(inboxEventLine(moved("ai", "a.md", "設定/a.md"), at), "AI が 12/10 16:50 に見出しを「設定」にした");
});

test("行の説明: 記録を古い順に 1 行ずつ、取消なら最後に理由。記録も理由もなければ出さない", () => {
  const item = makeInboxItem("b.md", { added_by: "ai", events: [added("ai", "a.md"), moved("user", "a.md", "b.md")] });
  assert.equal(inboxRowTip(item, at), "AI が 12/10 16:43 に入れた\n人が 12/10 16:50 に名前を「a」から「b」に変えた");
  assert.equal(inboxRowTip({ ...item, state: "cancelled", cancel_reason: "重複\n詳しくは…" }, at), "AI が 12/10 16:43 に入れた\n人が 12/10 16:50 に名前を「a」から「b」に変えた\n取消の理由: 重複\n詳しくは…");
  // ファイルを直に置いた候補（記録なし）は、取消の理由だけ
  assert.equal(inboxRowTip(makeInboxItem("外.md", { state: "cancelled", cancel_reason: "要らない" }), at), "取消の理由: 要らない");
  assert.equal(inboxRowTip(makeInboxItem("外.md"), at), undefined);
  // 戻した候補は、残っている理由を出さない
  assert.equal(inboxRowTip(makeInboxItem("外.md", { cancel_reason: "前の理由" }), at), undefined);
});
