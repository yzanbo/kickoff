import assert from "node:assert/strict";
import { test } from "vitest";
import type { Chat } from "@shared/chat/types";
import { EMPTY_STATE_COUNTS } from "@shared/chat/stateCounts";
import { makeChat } from "@shared/chat/testing";
import { allocateRows } from "@/foundation/ui/lib/progressive";
import { isFoldOpen } from "@/foundation/ui/hooks/foldRule";
import type { ChatBucket } from "@/features/chatList/ui";
import { inboxBucketView, pageBucketView, showsHead, type PageLayout } from "./bucketViewModel";

const bucket = (key: string, kind: ChatBucket["kind"], chats: Chat[] = [], extra: Partial<ChatBucket> = {}): ChatBucket => ({ key, kind, label: key, chats, drafts: [], counts: EMPTY_STATE_COUNTS, ...extra });
const PAGE: PageLayout = { mainKey: "p1", showGroups: true, ungroupedHead: true, guides: { open: "start", closed: null }, draftCounts: new Map() };
/** 覚えていないときに開いているか（forceOpen: 絞り込み中） */
const openAtFirst = (b: ChatBucket, forceOpen = false, page = PAGE) => isFoldOpen(pageBucketView(b, null, page).open, null, forceOpen);

test("覚えた開閉がなければ、アーカイブ済み・完了と取消の大グループは閉じ、ほかは開く。まとめない一覧と絞り込み中はいつも開く", () => {
  assert.equal(openAtFirst(bucket("p1/archived", "archived")), false);
  assert.equal(openAtFirst(bucket("p1/phase:done", "taskPhase", [], { taskPhase: "done" })), false);
  assert.equal(openAtFirst(bucket("p1/phase:none", "taskPhase", [], { taskPhase: null })), true);
  assert.equal(openAtFirst(bucket("p1/g1", "group")), true);
  assert.equal(openAtFirst(bucket("p1", "all")), true);
  assert.equal(isFoldOpen(pageBucketView(bucket("p1/archived", "archived"), null, PAGE).open, false, true), true);
});

test("最初に描く行の上限を上から並ぶ順に配り、閉じているまとまり（アーカイブ済みは初めは閉じる）には配らない", () => {
  const buckets = [bucket("p1/g1", "group", [makeChat(1), makeChat(2)]), bucket("p1/archived", "archived", [makeChat(3, { archived_at: "x" })]), bucket("p1/g2", "group", [makeChat(4), makeChat(5)])];
  const open = buckets.map((b) => openAtFirst(b));
  assert.deepEqual(open, [true, false, true]);
  assert.deepEqual(allocateRows(buckets.map((b, i) => (open[i] ? b.chats.length : 0)), 3), [2, 0, 1]);
});

test("No Chat Group: グループの見出しを出していれば覚えた開閉で包み（見出しは出すときだけ）、出していなければ見出しの下の一覧", () => {
  const ungrouped = bucket("p1/ungrouped", "ungrouped");
  assert.deepEqual(pageBucketView(ungrouped, null, PAGE), { head: "fold", open: { kind: "fold", key: "p1/ungrouped", defaultOpen: true }, main: false, splitPinned: true, empty: PAGE.guides });
  assert.deepEqual(pageBucketView(ungrouped, null, { ...PAGE, showGroups: false }), { head: "none", open: { kind: "always" }, main: true, splitPinned: true, empty: PAGE.guides });
});

test("空の「No Chat Group」は、見出しだけをドラッグの間だけ出す（グループから外す落とし先。ほかのウィンドウから運んでいるときも）。開閉と案内は見出しを出すときと同じ", () => {
  const ungrouped = bucket("p1/ungrouped", "ungrouped");
  const shown = pageBucketView(ungrouped, null, PAGE);
  const empty = pageBucketView(ungrouped, null, { ...PAGE, ungroupedHead: false });
  const FROM = [null, "local", "otherWindow"] as const;
  assert.deepEqual(FROM.map((from) => showsHead(shown, from)), [true, true, true]);
  assert.deepEqual(FROM.map((from) => showsHead(empty, from)), [false, true, true]);
  assert.deepEqual({ ...empty, head: shown.head }, shown);
  // 見出しのないまとまり（まとめないときの一覧・いちばん上の下書き）には、ドラッグの間も出さない
  const bare = [pageBucketView(ungrouped, null, { ...PAGE, showGroups: false }), pageBucketView(bucket("p1/drafts", "all"), null, PAGE)];
  assert.deepEqual(bare.map((view) => showsHead(view, "local")), [false, false]);
});

test("固定: いちばん外は開閉を覚える見出し、まとまりの中の固定（分けたときの小見出し）は中身だけ", () => {
  assert.equal(pageBucketView(bucket("p1/pinned", "pinned"), null, PAGE).head, "fold");
  assert.deepEqual(pageBucketView(bucket("p1/g1/pinned", "pinned"), bucket("p1/g1", "group"), PAGE).open, { kind: "always" });
});

test("タスクの状態の見出し: 開閉を覚え、固定は中の先頭に分ける（要対応の欄では中身だけ）", () => {
  const impl = bucket("p1/phase:impl", "taskPhase", [], { taskPhase: "impl" });
  assert.deepEqual(pageBucketView(impl, null, PAGE), { head: "fold", open: { kind: "fold", key: "p1/phase:impl", defaultOpen: true }, main: false, splitPinned: true, empty: null });
  assert.equal(inboxBucketView(impl).head, "bare");
});

test("一覧の上の要対応: 状態とプロジェクトの見出しは開閉を覚え、ほかの種類は中身だけ", () => {
  assert.deepEqual(inboxBucketView(bucket("waiting:unread", "status")).open, { kind: "fold", key: "waiting:unread", defaultOpen: true });
  assert.equal(inboxBucketView(bucket("waiting:project:1", "project")).head, "fold");
  assert.equal(inboxBucketView(bucket("p1", "all")).head, "bare");
});
