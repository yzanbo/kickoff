import assert from "node:assert/strict";
import { test } from "vitest";
import type { DropSide } from "@/foundation/ui/lib/moveInList";
import { dropFixture, resolveDrop, type Dragged, type DropTargetRef, type TargetVerdict } from "@/features/chatList/ui/testing";
import { SIDEBAR_DROP_RULES, type SidebarDropTypes } from "./sidebarDrops";

const { chatOf, lookup, variants, task } = dropFixture;
const ALL = { archived: true, foreign: true, child: true };
// 行の並べ替えの範囲: 1・5・8 は同じまとまり（s）、6 はアーカイブ済み（a）。保存する並びは 1・5・8・6
const order = { ids: [1, 5, 8, 6], scope: new Map([[1, "s"], [5, "s"], [8, "s"], [6, "a"]]) };

/** 種類ごとの、判断に渡す値（プロジェクト 1。グループ・まとまりのアーカイブ済みは 7、タスクは 3、行は 8、子の行は 1） */
const contexts: { [K in keyof SidebarDropTypes]: SidebarDropTypes[K]["context"] } = {
  projectPage: { projectId: 1 },
  projectDot: { projectId: 1 },
  archiveFoot: { projectId: 1 },
  archiveRow: { projectId: 1 },
  bucketArchive: { projectId: 1, groupId: 7 },
  restoreList: { projectId: 1 },
  group: { projectId: 1, groupId: 7, handles: ALL, draft: true },
  ungrouped: { projectId: 1, groupId: null, handles: ALL, draft: true },
  taskBucket: { projectId: 1, task },
  row: { chat: chatOf(8)!, order, flatList: false },
  childRow: { chat: chatOf(1)!, order, flatList: false },
};

/** 判断を短く書いたもの（ok> は外側にも渡す ok） */
const short = (v: TargetVerdict) => (v.kind === "ok" && v.passOn ? "ok>" : v.kind);
const verdictOf = (kind: keyof SidebarDropTypes, dragged: Dragged, half: DropSide = "after") => {
  const d = resolveDrop([{ id: kind, kind, context: contexts[kind], half }], dragged, SIDEBAR_DROP_RULES, lookup);
  return d.kind === "none" ? ({ kind: "pass" } as const) : d.verdict;
};

// 列: same・mixed・other・otherWindowOver・otherWindowDrop・busy・child・archived・draft・otherWindowDraft・empty（dropFixture.variants の順）
const TABLE: Record<keyof SidebarDropTypes, string> = {
  projectPage: "ignore blocked ok pass pass ignore ignore ignore pass pass ignore",
  projectDot: "ignore blocked ok pass pass ignore ignore ignore pass pass ignore",
  archiveFoot: "ok blocked pass pass pass blocked ok ignore pass pass ignore",
  archiveRow: "ok blocked pass pass pass blocked ok ignore pass pass ignore",
  bucketArchive: "ok blocked pass pass pass blocked ok ok pass pass ignore",
  restoreList: "ignore blocked pass pass pass ignore ignore ok pass pass ignore",
  group: "ok> blocked ok ok> ok> ok> ok> ok> ok> ok> ok>",
  ungrouped: "ok> blocked ok ok> ok> ok> ok> ok> ok> ok> ok>",
  taskBucket: "ok blocked pass pass pass ok blocked blocked pass pass ignore",
  row: "ok pass pass pass pass ok pass pass pass pass pass",
  childRow: "pass pass pass pass pass pass ignore pass pass pass pass",
};

test("サイドバーの落とし先 × 運ぶもの: いまの落とし先と同じ判断（pass は外へ渡す・ignore は受けて何もしない・ok> は外側にも渡す）", () => {
  for (const [kind, row] of Object.entries(TABLE) as [keyof SidebarDropTypes, string][]) {
    const got = Object.values(variants).map((dragged) => short(verdictOf(kind, dragged)));
    assert.deepEqual(got.join(" "), row, kind);
  }
});

test("サイドバーの落とし先: 計画と知らせは dropPlan の判断のまま（グループは移す・戻す・外す・ほかのプロジェクトから移すを分け、下書きはその下書き）", () => {
  const plan = (kind: keyof SidebarDropTypes, dragged: Dragged) => {
    const v = verdictOf(kind, dragged);
    assert.equal(v.kind, "ok", kind);
    return v.kind === "ok" ? v.plan : undefined;
  };
  const ids = (list: readonly { id: number }[]) => list.map((c) => c.id);
  const group = (dragged: Dragged) => {
    const p = plan("group", dragged) as SidebarDropTypes["group"]["plan"];
    return p.kind === "chats" ? { move: ids(p.plan.move), restore: ids(p.plan.restore), detach: ids(p.plan.detach), foreign: ids(p.plan.foreign) } : p;
  };
  assert.deepEqual(group(variants.same), { move: [1], restore: [], detach: [], foreign: [] });
  assert.deepEqual(group(variants.archived), { move: [], restore: [6], detach: [], foreign: [] });
  assert.deepEqual(group(variants.child), { move: [], restore: [], detach: [2], foreign: [] });
  assert.deepEqual(group(variants.other), { move: [], restore: [], detach: [], foreign: [20] });
  assert.deepEqual(group(variants.draft), { kind: "draft", draft: { panel: "p", key: "k", projectId: 1 } });
  // ほかのウィンドウからの下書きは、落としたときに読む
  assert.deepEqual(group(variants.otherWindowDraft), { kind: "draft", draft: undefined });
  // 作業中のものは除いて知らせる（まとまりのアーカイブ済みは、残りをアーカイブしてグループも移す）
  assert.deepEqual(verdictOf("bucketArchive", dropFixture.local(1, 5)), {
    kind: "ok",
    plan: { archive: [chatOf(1)], regroup: [chatOf(1)] },
    note: "作業中の 1 件はアーカイブしません",
    passOn: false,
  });
  assert.deepEqual(verdictOf("archiveFoot", variants.busy), { kind: "blocked", reason: "作業中のチャットはアーカイブできません" });
});

test("下書きを受けないグループ（draft: false）と、ほかのプロジェクトの下書きは外へ渡す", () => {
  const otherDraft: Dragged = { kind: "draft", draft: { panel: "p", key: "k", projectId: 2 }, local: true };
  assert.equal(verdictOf("group", otherDraft).kind, "pass");
  const d = resolveDrop([{ id: "g", kind: "group", context: { ...contexts.group, draft: false }, half: "after" }], variants.draft, SIDEBAR_DROP_RULES, lookup);
  assert.equal(d.kind, "none");
});

/** 道筋の落とし先（内側から。ID は種類と同じ） */
const ref = <K extends keyof SidebarDropTypes>(kind: K, context: SidebarDropTypes[K]["context"] = contexts[kind], half: DropSide = "after", id: string = kind): DropTargetRef => ({ id, kind, context, half });

test("入れ子: グループの中で受けたら、外のプロジェクトのページは同じプロジェクトのチャットを受けず（ignore）、印はグループだけ・外へは渡さない", () => {
  const d = resolveDrop([ref("group"), ref("projectPage")], variants.same, SIDEBAR_DROP_RULES, lookup);
  assert.equal(d.kind === "taken" && d.target.id, "group");
  assert.deepEqual(d.kind === "taken" && [d.marks, d.keeps], [[{ id: "group", mark: "ok" }], true]);
});

test("入れ子: ほかのプロジェクトのチャットをグループへ落とすと、グループだけが受けて外のページへ渡さない（ページの印も付けない）", () => {
  const d = resolveDrop([ref("group"), ref("projectPage", { projectId: 1 }, "after", "page")], variants.other, SIDEBAR_DROP_RULES, lookup);
  assert.deepEqual(d.kind === "taken" && [d.target.id, d.marks, d.keeps], ["group", [{ id: "group", mark: "ok" }], true]);
});

test("入れ子: No Chat Group の中の「アーカイブ済み」は、このウィンドウのチャットならアーカイブ（グループも外す）。ほかのウィンドウからは No Chat Group が受ける", () => {
  const path = [ref("bucketArchive", { projectId: 1, groupId: null }), ref("ungrouped"), ref("projectPage")];
  const mine = resolveDrop(path, variants.same, SIDEBAR_DROP_RULES, lookup);
  assert.equal(mine.kind === "taken" && mine.target.id, "bucketArchive");
  assert.deepEqual(mine.kind === "taken" && mine.verdict.kind === "ok" && mine.verdict.plan, { archive: [chatOf(1)], regroup: [chatOf(1)] });
  // dragover: 中身が読めないので No Chat Group が受け（印は No Chat Group）、外のページへも渡す
  const over = resolveDrop(path, variants.otherWindowOver, SIDEBAR_DROP_RULES, lookup);
  assert.deepEqual(over.kind === "taken" && [over.target.id, over.marks, over.keeps], ["ungrouped", [{ id: "ungrouped", mark: "ok" }], false]);
  // 落としたとき: 読めた中身を No Chat Group へ移す（印と同じ落とし先）
  const drop = resolveDrop(path, variants.otherWindowDrop, SIDEBAR_DROP_RULES, lookup);
  assert.equal(drop.kind === "taken" && drop.target.id, "ungrouped");
  assert.deepEqual(drop.kind === "taken" && drop.verdict.kind === "ok" && drop.verdict.plan, { kind: "chats", plan: { move: [chatOf(1)], restore: [], detach: [], foreign: [] } });
});

test("入れ子: 開いた親の子の行が受けない（子チャットのドラッグでない）ときは、親の行が並べ替えで受ける（親の行の要素の半分で前後）", () => {
  const child = ref("childRow", { chat: chatOf(2)!, order, flatList: false }, "before", "list/1/2");
  const parent = ref("row", { chat: chatOf(1)!, order, flatList: false }, "after", "list/1");
  const d = resolveDrop([child, parent, ref("ungrouped")], dropFixture.local(8), SIDEBAR_DROP_RULES, lookup);
  assert.deepEqual(d.kind === "taken" && [d.target.id, d.marks, d.keeps], ["list/1", [{ id: "list/1", mark: "after" }], true]);
});

test("入れ子: 印は道筋の落とし先の ID に付ける（同じキーのほかの落とし先には付けない）", () => {
  const d = resolveDrop([ref("group", contexts.group, "after", "a:7"), ref("projectPage", { projectId: 1 }, "after", "b:7")], variants.archived, SIDEBAR_DROP_RULES, lookup);
  assert.deepEqual(d.kind === "taken" && d.marks, [{ id: "a:7", mark: "ok" }]);
});
