import assert from "node:assert/strict";
import { test } from "vitest";
import { addOpened, addPicked, forgetRecent, HALF_LIFE_MS, MERGE_MS, parsePicks, parseRecents, RECENT_LIMIT, recentKey, recentToShow, usageBoosts, type RecentEntry, type RecentRef } from "./recentModel";

const chat = (id: number, projectId = 1): RecentRef => ({ kind: "chat", id: String(id), projectId });
const keys = (entries: readonly RecentEntry[]) => entries.map(recentKey);
const MINUTE = 60_000;

test("addOpened: 開いたものをいちばん上に置き、同じものは 1 行のまま上げる", () => {
  let e: RecentEntry[] = [];
  e = addOpened(e, chat(1), { now: 0 });
  e = addOpened(e, chat(2), { now: MINUTE });
  e = addOpened(e, chat(1), { now: 2 * MINUTE });
  assert.deepEqual(keys(e), ["chat:1", "chat:2"]);
  assert.equal(e[0].at, 2 * MINUTE);
});

test("addOpened: 作業場所が違えば別のもの", () => {
  const file = { kind: "file", id: "src/a.ts", projectId: 1 };
  const e = addOpened(addOpened([], file, { now: 0 }), { ...file, worktree: "/w/login" }, { now: MINUTE });
  assert.deepEqual(keys(e), ["file:src/a.ts@/w/login", "file:src/a.ts"]);
});

test("addOpened: 続けて届いた同じものの知らせは 1 回に数え、AI が開いた印は残す。人が開き直せば外れる", () => {
  // AI が開いた知らせのすぐあとに、画面が描いた知らせ
  let e = addOpened([], chat(1), { now: 0, byAi: true });
  e = addOpened(e, chat(1), { now: 1000 });
  assert.equal(e[0].weight, 1);
  assert.equal(e[0].byAi, true);
  // 少したってから人が開き直した
  e = addOpened(e, chat(1), { now: 1000 + MERGE_MS });
  assert.equal(e[0].byAi, undefined);
  assert.ok(e[0].weight > 1.9);
});

test("addOpened: 上限を超えたら古いものから捨てる", () => {
  let e: RecentEntry[] = [];
  for (let i = 0; i <= RECENT_LIMIT; i++) e = addOpened(e, chat(i), { now: i * MINUTE });
  assert.equal(e.length, RECENT_LIMIT);
  assert.equal(e.at(-1)?.id, "1");
});

const boostOf = (entries: readonly RecentEntry[], picks: Parameters<typeof usageBoosts>[1], key: string, query: string, now: number) => usageBoosts(entries, picks, query, now).get(key) ?? 0;

test("usageBoosts: よく・最近開いたものほど大きく、古いほど軽い", () => {
  let e: RecentEntry[] = [];
  for (let i = 0; i < 5; i++) e = addOpened(e, chat(1), { now: i * 10 * MINUTE });
  e = addOpened(e, chat(2), { now: 50 * MINUTE });
  const now = 60 * MINUTE;
  assert.ok(boostOf(e, [], "chat:1", "", now) > boostOf(e, [], "chat:2", "", now));
  assert.equal(boostOf(e, [], "chat:3", "", now), 0);
  // 半減期を何回もたてば、ほとんど 0
  assert.ok(boostOf(e, [], "chat:1", "", now + 20 * HALF_LIFE_MS) < 0.01);
});

test("usageBoosts: 打った言葉と選んだ行の組は、同じ言葉なら全部・頭が同じなら半分を足す（表記の揺れはそろえる）", () => {
  const picks = addPicked([], "へんこう", "view:changes", 0);
  const exact = boostOf([], picks, "view:changes", "ヘンコウ", MINUTE);
  const head = boostOf([], picks, "view:changes", "へ", MINUTE);
  assert.ok(exact > head && head > 0);
  assert.equal(boostOf([], picks, "view:changes", "ふぁ", MINUTE), 0);
  assert.equal(boostOf([], picks, "view:files", "へんこう", MINUTE), 0);
  // 開いた分と組の分を足す（載っていない鍵は出さない）
  const both = usageBoosts(addOpened([], { kind: "view", id: "changes", projectId: 1 }, { now: 0 }), picks, "へんこう", MINUTE);
  assert.ok((both.get("view:changes") ?? 0) > exact);
  assert.deepEqual([...both.keys()], ["view:changes"]);
  // 空の言葉は覚えない
  assert.equal(addPicked([], "  ", "view:changes", 0).length, 0);
});

test("recentToShow: いま見ているもの・出せないものを除いて新しい順に limit 件", () => {
  let e: RecentEntry[] = [];
  for (let i = 1; i <= 8; i++) e = addOpened(e, chat(i), { now: i * MINUTE });
  const shown = new Set(["chat:8"]);
  const rows = recentToShow(e, { shown, canShow: (r) => r.id !== "6", limit: 5 });
  assert.deepEqual(
    rows.map((r) => r.id),
    ["7", "5", "4", "3", "2"],
  );
});

test("forgetRecent: その 1 件と、その行の使い方の組だけを消す（ほかの行の組は残す）", () => {
  let e: RecentEntry[] = [];
  for (let i = 1; i <= 3; i++) e = addOpened(e, chat(i), { now: i * MINUTE });
  const picks = addPicked(addPicked([], "a", "chat:2", MINUTE), "a", "chat:3", MINUTE);
  const next = forgetRecent(e, picks, "chat:2");
  assert.deepEqual(keys(next.entries), ["chat:3", "chat:1"]);
  assert.deepEqual(
    next.picks.map((p) => p.key),
    ["chat:3"],
  );
  assert.equal(boostOf(next.entries, next.picks, "chat:2", "a", 4 * MINUTE), 0);
});

test("parseRecents・parsePicks: 形の合わない項目は捨てる", () => {
  const recents = parseRecents([{ kind: "chat", id: "1", projectId: 1, at: 1, weight: 1 }, { kind: "chat", id: 2, projectId: 1, at: 1, weight: 1 }, null, { kind: "note", id: "notes:a.md", projectId: null, at: 1, weight: 2, byAi: true, worktree: "" }]);
  assert.deepEqual(recents, [
    { kind: "chat", id: "1", projectId: 1, at: 1, weight: 1 },
    { kind: "note", id: "notes:a.md", projectId: null, at: 1, weight: 2, byAi: true },
  ]);
  assert.equal(parseRecents({}), undefined);
  assert.deepEqual(parsePicks([{ query: "へ", key: "a", at: 1, weight: 1 }, { query: 1 }]), [{ query: "へ", key: "a", at: 1, weight: 1 }]);
});
