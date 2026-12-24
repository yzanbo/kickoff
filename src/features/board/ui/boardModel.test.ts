import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { makeProject, makeProjectGroup } from "@shared/projects/testing";
import type { Project } from "@shared/projects/types";
import type { FoldRule } from "@/foundation/ui/hooks/foldRule";
import type { DraftTarget } from "@/features/chatList/ui";
import type { BoardModel, BoardPart } from "./boardModel";
import { ALL_OPEN, boardFoldRules, boardRangeOrder, type SavedFold } from "./boardRangeModel";
import type { BoardKind, BoardLane } from "./layout";
import { BASE_BOARD_DATA, BOARD_SNAP_UNGROUPED, boardLayoutCombos, boardModelOf, boardSnapCombos, type BoardData } from "./testing";

/** 覚えた開閉がない（レーンは既定、アーカイブ済みは閉じている） */
const DEFAULTS: SavedFold = () => null;
/** 渡したキーだけ覚えた値（ほかは覚えていない） */
const saved =
  (values: Record<string, boolean>): SavedFold =>
  (key) =>
    values[key] ?? null;
const keysOf = (rules: readonly FoldRule[]) => rules.flatMap((r) => (r.kind === "fold" ? [r.key] : []));
/** レーン（プロジェクトのグループの区分をまたいで、上から描く順） */
const lanesOf = (model: BoardModel) => (model.kind === "kanban" ? (model.sections ?? []).flatMap((s) => s.lanes) : []);
const columnKeys = (model: BoardModel) => {
  assert.equal(model.kind, "kanban");
  const part = model.kind === "kanban" ? model.whole : null;
  return part?.kind === "groups" || part?.kind === "columns" || part?.kind === "list" ? part.columns.map((c) => c.bucket.key) : [];
};

test("状態の列（ボード）: いちばん左に下書きの列、列ごとのアーカイブ済みは閉じていると範囲に入らず、開くとその列の後ろに入る", () => {
  const model = boardModelOf("project", { view: "board", lanes: "none", columns: "state" });
  assert.deepEqual(columnKeys(model), ["p1/status:running", "p1/status:needs_input", "p1/status:unread", "p1/status:read", "p1/status:failed"]);
  assert.ok(model.kind === "kanban" && model.whole?.kind === "columns");
  assert.deepEqual(model.whole.draftColumn?.map((d) => d.key), ["d1", "d2"]);
  assert.deepEqual(model.whole.columns.flatMap((c) => c.drafts), []);
  assert.deepEqual(boardRangeOrder(model, DEFAULTS), [1, 3, 7, 4, 5, 8]);
  assert.deepEqual(boardRangeOrder(model, saved({ "p1/status:read/archived": true })), [1, 3, 7, 4, 5, 11, 6, 2, 8]);
  assert.deepEqual(keysOf(boardFoldRules(model)), columnKeys(model).map((k) => `${k}/archived`));
});

test("リスト: アーカイブ済みはいちばん下の 1 つのまとまり（レーンに分けなければキー archived）で、中は状態の列の順", () => {
  const model = boardModelOf("project", { view: "list", lanes: "none", columns: "state" });
  assert.deepEqual(boardRangeOrder(model, DEFAULTS), [1, 3, 7, 4, 5, 8]);
  assert.deepEqual(boardRangeOrder(model, saved({ archived: true })), [1, 3, 7, 4, 5, 8, 11, 6, 2]);
  assert.deepEqual(keysOf(boardFoldRules(model)), ["archived"]);
  assert.ok(model.kind === "kanban" && model.whole?.kind === "list");
  assert.equal(model.whole.archived.count, 3);
});

test("分けない並び: 下書き → チャット、アーカイブ済みはキー flat/archived（レーンに分けたらレーンのキー/archived）", () => {
  const model = boardModelOf("project", { view: "board", lanes: "none", columns: "none" });
  assert.ok(model.kind === "kanban" && model.whole?.kind === "flat");
  assert.deepEqual(model.whole.drafts.map((d) => d.key), ["d1", "d2"]);
  assert.deepEqual(boardRangeOrder(model, DEFAULTS), [8, 7, 5, 4, 3, 1]);
  assert.deepEqual(boardRangeOrder(model, saved({ "flat/archived": true })), [8, 7, 5, 4, 3, 1, 11, 6, 2]);
  const lanes = boardModelOf("project", { view: "board", lanes: "worktree", columns: "none" });
  assert.deepEqual(keysOf(boardFoldRules(lanes)), ["p1/w:main", "p1/w:main/archived", "p1/w:/wt/a", "p1/w:/wt/a/archived"]);
});

test("レーン: 閉じたレーンのカードは範囲に入らない（完了・取消のタスクのレーンは、覚えていなければ閉じている）", () => {
  const model = boardModelOf("project", { view: "board", lanes: "task", columns: "state" });
  assert.deepEqual(
    lanesOf(model).map((l) => [l.bucket.key, l.open.defaultOpen]),
    [
      ["p1/t:1", true],
      ["p1/t:2", false],
      ["p1/t:none", true],
    ],
  );
  assert.deepEqual(boardRangeOrder(model, DEFAULTS), [3, 1, 7, 4, 8]);
  assert.deepEqual(boardRangeOrder(model, saved({ "p1/t:2": true })), [3, 5, 1, 7, 4, 8]);
  assert.deepEqual(boardRangeOrder(model, saved({ "p1/t:1": false })), [1, 7, 4, 8]);
});

/** 中身の見出しに出る数の合計（下書きの列・状態の列・グループの列。分けない並びは見出しがないので、並ぶ数） */
function headTotal(part: BoardPart<DraftTarget>): number {
  const total = (counts: readonly number[]) => counts.reduce((a, b) => a + b, 0);
  if (part.kind === "flat") return part.drafts.length + part.active.length;
  if (part.kind === "groups") return total(part.columns.map((c) => c.active.length + c.bucket.drafts.length));
  return (part.draftColumn?.length ?? 0) + total(part.columns.map((c) => c.active.length + c.drafts.length));
}

test("レーンの見出しの数: 下書きは数え、アーカイブ済みは数えない（どの分け方でも、中の見出しの数の合計と同じ）", () => {
  const counts = (kind: BoardKind, lanes: BoardLane) => lanesOf(boardModelOf(kind, { view: "board", lanes, columns: "state" })).map((l) => [l.bucket.key, l.count]);
  // グループ 4 はチャット 3 件（アーカイブ済み 1 件）と下書き 1 件
  assert.deepEqual(counts("project", "group"), [["p1/g4", 3], ["p1/g5", 1], ["p1/ungrouped", 4]]);
  assert.deepEqual(counts("all", "project").map(([, count]) => count), [8, 2]);
  for (const kind of ["project", "all"] as BoardKind[])
    for (const { name, state } of boardLayoutCombos(kind))
      for (const lane of lanesOf(boardModelOf(kind, state))) assert.equal(lane.count, lane.part && headTotal(lane.part), `${kind} ${name} ${lane.bucket.key}`);
});

test("レーンの見出しの数: アーカイブ済みだけに絞っている間は、アーカイブ済みも数える（閉じたレーンが空に見えないように）", () => {
  const counts = (archive: BoardData["archive"]) =>
    lanesOf(boardModelOf("project", { view: "board", lanes: "group", columns: "state" }, { ...BASE_BOARD_DATA, archive })).map((l) => [l.bucket.key, l.count]);
  // グループ 4・No Chat Group はアーカイブ済み 1 件と下書き 1 件、グループ 5 はアーカイブ済み 1 件
  assert.deepEqual(counts("archived"), [["p1/g4", 2], ["p1/g5", 1], ["p1/ungrouped", 2]]);
  assert.deepEqual(counts("active"), counts("all"));
});

test("グループの列: No Chat Group は覚えた位置、覚えていなければボードは先頭・リストはいちばん下。レーンのグループは位置を見ず No Chat Group がいちばん下", () => {
  const board = (data: BoardData) => columnKeys(boardModelOf("project", { view: "board", lanes: "none", columns: "groups" }, data));
  assert.deepEqual(board(BASE_BOARD_DATA), ["p1/ungrouped", "p1/g4", "p1/g5"]);
  assert.deepEqual(board({ ...BASE_BOARD_DATA, ungroupedAt: { 1: [4] } }), ["p1/g4", "p1/ungrouped", "p1/g5"]);
  // 全プロジェクトのボードのリスト（プロジェクトのレーンの中のグループの列）
  const list = (data: BoardData) => {
    const model = boardModelOf("all", { view: "list", lanes: "project", columns: "groups" }, data);
    return lanesOf(model).map((l) => (l.part?.kind === "groups" ? l.part.columns.map((c) => c.bucket.key) : []));
  };
  assert.deepEqual(list(BASE_BOARD_DATA), [
    ["p1/g4", "p1/g5", "p1/ungrouped"],
    ["p2/g7", "p2/ungrouped"],
  ]);
  assert.deepEqual(list({ ...BASE_BOARD_DATA, ungroupedAt: { 1: [] } }), [
    ["p1/ungrouped", "p1/g4", "p1/g5"],
    ["p2/g7", "p2/ungrouped"],
  ]);
  // レーン: グループ（snap-all の No Chat Group を覚えた組）。ボードとリストのどちらも、覚えた位置によらず No Chat Group がいちばん下
  for (const { name, state } of BOARD_SNAP_UNGROUPED) {
    const model = boardModelOf("project", state, { ...BASE_BOARD_DATA, ungroupedAt: { 1: [] } });
    assert.deepEqual(
      lanesOf(model).map((l) => l.bucket.key),
      ["p1/g4", "p1/g5", "p1/ungrouped"],
      name,
    );
  }
});

test("すべてのチャットがグループに入っていても、No Chat Group のレーン・列を出す（カードを落としてグループから外せるように）", () => {
  const data: BoardData = { ...BASE_BOARD_DATA, allGrouped: true };
  for (const view of ["board", "list"] as const) {
    const lanes = lanesOf(boardModelOf("project", { view, lanes: "group", columns: "state" }, data)).map((l) => [l.bucket.key, l.bucket.chats.length]);
    assert.deepEqual(lanes, [["p1/g4", 3], ["p1/g5", 2], ["p1/ungrouped", 0]], view);
  }
  assert.deepEqual(columnKeys(boardModelOf("project", { view: "board", lanes: "none", columns: "groups" }, data)), ["p1/ungrouped", "p1/g4", "p1/g5"]);
});

test("グループの列で新しいチャットを始める所: レーンの作業場所で始め、レーンのタスクにつなぐ（フォルダの見つからない作業場所のレーンでは始めない）", () => {
  const startsOf = (kind: BoardKind, lanes: "none" | "worktree" | "task" | "project", data?: BoardData) => {
    const model = boardModelOf(kind, { view: "board", lanes, columns: "groups" }, data);
    assert.ok(model.kind === "kanban");
    const parts = model.sections ? lanesOf(model).map((l) => [l.bucket.key, l.part] as const) : [["", model.whole] as const];
    return parts.map(([key, part]) => [key, part?.kind === "groups" ? part.newChat : undefined]);
  };
  const gone = makeChat(30, { worktree_path: "/wt/gone", branch: "gone" });
  assert.deepEqual(startsOf("project", "worktree", { ...BASE_BOARD_DATA, more: [gone] }), [
    ["p1/w:main", { projectId: 1 }],
    ["p1/w:/wt/a", { projectId: 1, worktree: "/wt/a" }],
    ["p1/w:/wt/gone", null],
  ]);
  assert.deepEqual(startsOf("project", "task"), [
    ["p1/t:1", { projectId: 1, task: { number: 1, name: "タスク1" } }],
    ["p1/t:2", { projectId: 1, task: { number: 2, name: "タスク2" } }],
    ["p1/t:none", { projectId: 1 }],
  ]);
  assert.deepEqual(startsOf("all", "project").map(([, place]) => place), [{ projectId: 1 }, { projectId: 2 }]);
  assert.deepEqual(startsOf("project", "none"), [["", { projectId: 1 }]]);
});

test("グループ×状態: グループの列の中を状態の順に分け、アーカイブ済みはグループの列のいちばん下（キーはグループのキー/archived）", () => {
  const byState = boardModelOf("project", { view: "board", lanes: "none", columns: "groupsState" });
  assert.deepEqual(boardRangeOrder(byState, DEFAULTS), [4, 5, 8, 1, 7, 3]);
  assert.deepEqual(boardRangeOrder(byState, saved({ "p1/g4/archived": true })), [4, 5, 8, 1, 7, 2, 3]);
  // グループだけ（状態で分けない）は、グループの中が並び順のまま
  assert.deepEqual(boardRangeOrder(boardModelOf("project", { view: "board", lanes: "none", columns: "groups" }), DEFAULTS), [8, 5, 4, 7, 1, 3]);
});

test("タスクの状態の列: 下書きは、送るとつなぐタスクの状態の列の頭に入る（つながないもの・もうないタスクのものはタスクなし）。下書きの列は出さない", () => {
  const moreDrafts = { d4: { task: { number: 1, name: "タスク1" } }, d5: { task: { number: 99, name: "消したタスク" } } };
  const model = boardModelOf("project", { view: "board", lanes: "none", columns: "taskState" }, { ...BASE_BOARD_DATA, moreDrafts });
  assert.ok(model.kind === "kanban" && model.whole?.kind === "columns");
  assert.equal(model.whole.draftColumn, null);
  // タスク 1 は実装中（チャット 3 と同じ列）
  const home = model.whole.columns.find((c) => c.active.some((chat) => chat.id === 3))?.bucket.key;
  assert.deepEqual(
    model.whole.columns.filter((c) => c.drafts.length > 0).map((c) => [c.bucket.key, c.drafts.map((d) => d.key)]),
    [[home, ["d4"]], ["p1/phase:none", ["d1", "d2", "d5"]]],
  );
  assert.deepEqual(boardRangeOrder(model, DEFAULTS), [3, 5, 8, 7, 4, 1]);
});

test("フィード: 返答のあるチャットを返答の新しい順に、アーカイブ済みはキー feed/archived のまとまりへ", () => {
  const model = boardModelOf("all", { view: "feed", lanes: "project", columns: "groups" });
  assert.equal(model.kind, "feed");
  assert.deepEqual(boardRangeOrder(model, DEFAULTS), [4, 20, 1, 8]);
  assert.deepEqual(boardRangeOrder(model, saved({ "feed/archived": true })), [4, 20, 1, 8, 2, 21]);
  // プロジェクトのボードはフィードを出さない（ボードの表示で描く）
  assert.equal(boardModelOf("project", { view: "feed", lanes: "none", columns: "state" }).kind, "kanban");
});

/** a が b の部分列か */
const isSubsequence = (a: readonly number[], b: readonly number[]) => {
  let i = 0;
  for (const x of b) if (x === a[i]) i++;
  return i === a.length;
};

/** プロジェクト 2 をグループ 11 に入れたデータ（グループ 12 は空。first はプロジェクト 1） */
const groupedData = (first: Partial<Project>, projects: (one: Project, two: Project) => Project[]): BoardData => ({
  ...BASE_BOARD_DATA,
  projectGroups: { layout: { groups: [makeProjectGroup(11), makeProjectGroup(12)], ungrouped_position: null }, projects: projects(makeProject(1, first), makeProject(2, { group_id: 11 })) },
});
const GROUPED = groupedData({}, (one, two) => [two, one]);
const headsOf = (model: BoardModel) => (model.kind === "kanban" ? model.sections?.map((s) => [s.head && (s.head.slot?.id ?? "none"), s.lanes.map((l) => l.bucket.projectId)]) : undefined);

test("プロジェクトのグループ: プロジェクトのレーンだけを見出しで区切り、閉じた見出しの中のカードは範囲に入らない（レーンのないグループは出さない）", () => {
  const model = boardModelOf("all", { view: "board", lanes: "project", columns: "state" }, GROUPED);
  assert.deepEqual(headsOf(model), [
    [11, [2]],
    ["none", [1]],
  ]);
  assert.deepEqual(boardRangeOrder(model, saved({ "projectGroup:none": false })), [20]);
  assert.ok(!boardRangeOrder(model, saved({ "projectGroup:11": false })).includes(20));
  // グループの列も、プロジェクトのレーンに分かれるので見出しを付ける
  assert.deepEqual(headsOf(boardModelOf("all", { view: "list", lanes: "project", columns: "groups" }, GROUPED))?.map(([id]) => id), [11, "none"]);
  // 共通のレーンは、見出しの外の先頭
  assert.deepEqual(headsOf(boardModelOf("all", { view: "board", lanes: "project", columns: "state" }, groupedData({ kind: "common" }, (common, two) => [common, two]))), [
    [null, [1]],
    [11, [2]],
  ]);
  // 作業場所のレーン・グループが 1 つもないとき・プロジェクトのボードは、見出しのない区分 1 つ
  for (const [kind, lane, data] of [
    ["all", "worktree", GROUPED],
    ["all", "project", BASE_BOARD_DATA],
    ["project", "worktree", GROUPED],
  ] as const)
    assert.deepEqual(headsOf(boardModelOf(kind, { view: "board", lanes: lane, columns: "state" }, data))?.map(([id]) => id), [null], `${kind} ${lane}`);
});

test("不変条件 B1・B2: どの描き分けでも、カードは 1 つずつ違い、範囲の並びは描くカードの並びの部分列で、閉じたものの中は入らない", () => {
  const data: BoardData[] = [
    BASE_BOARD_DATA,
    { archive: "active", ungroupedAt: {} },
    { archive: "archived", ungroupedAt: {} },
    { archive: "all", ungroupedAt: { 1: [4], 2: [] } },
    { ...BASE_BOARD_DATA, allGrouped: true },
    GROUPED,
  ];
  let checked = 0;
  for (const kind of ["project", "all"] as BoardKind[]) {
    for (const { name, state } of boardLayoutCombos(kind)) {
      for (const d of data) {
        const label = `${kind} ${name} ${JSON.stringify(d)}`;
        const model = boardModelOf(kind, state, d);
        const all = boardRangeOrder(model, ALL_OPEN);
        // B1: 同じカードは 2 か所に出ない
        assert.equal(new Set(all).size, all.length, `${label}: カードが重なる`);
        const ruleKeys = keysOf(boardFoldRules(model));
        // 開閉のキーが重なるのは、プロジェクトのボードでレーンに分けたときのグループの列のアーカイブ済みだけ
        // （グループの列のキーはプロジェクトのグループのキーなので、レーンが違っても同じキーで覚える。いまのまま）
        const shared = ruleKeys.filter((k, i) => ruleKeys.indexOf(k) !== i);
        assert.ok(
          shared.every((k) => /\/(g\d+|ungrouped)\/archived$/.test(k)),
          `${label}: 重なる開閉のキー ${shared.join("・")}`,
        );
        const keys = [...new Set(ruleKeys)];
        // B2: 既定の開閉・1 つおきに閉じる・すべて閉じるの、どれでも部分列
        const alternate = saved(Object.fromEntries(keys.map((k, i) => [k, i % 2 === 1])));
        const allClosed = saved(Object.fromEntries(keys.map((k) => [k, false])));
        for (const fold of [DEFAULTS, alternate, allClosed]) assert.ok(isSubsequence(boardRangeOrder(model, fold), all), `${label}: 範囲の並びが描く並びの部分列でない`);
        // 1 つだけ閉じると、そのキーのまとまりの中のカードだけが抜ける（描く並びの中で続いた所。同じキーのまとまりがいくつもあれば、その数まで）
        for (const key of keys) {
          const range = new Set(boardRangeOrder(model, saved(Object.fromEntries(keys.map((k) => [k, k !== key])))));
          const blocks = all.filter((id, i) => !range.has(id) && (i === 0 || range.has(all[i - 1]!))).length;
          assert.ok(blocks <= ruleKeys.filter((k) => k === key).length, `${label}: ${key} を閉じて抜けるカードが ${blocks} か所に分かれる`);
        }
        // アーカイブ済みのまとまりがすべて閉じていて、レーンが開いていれば、アーカイブ済みのカードは入らない
        const archivedClosed = saved(Object.fromEntries(keys.map((k) => [k, !k.endsWith("archived")])));
        const archivedIds = new Set(boardRangeOrder(model, ALL_OPEN).filter((id) => [2, 6, 11, 21].includes(id)));
        assert.deepEqual(
          boardRangeOrder(model, archivedClosed).filter((id) => archivedIds.has(id)),
          [],
          `${label}: 閉じたアーカイブ済みのカードが範囲に入る`,
        );
        checked++;
      }
    }
  }
  assert.ok(checked > 100, `回した組が少ない（${checked}）`);
});

test("snap-all の組: 初めの見え方と 1 項目ずつ変えた組で、描き分けが重ならない（全プロジェクトのボードはリスト × 列: グループも入る）", () => {
  for (const kind of ["project", "all"] as BoardKind[]) {
    const combos = boardSnapCombos(kind);
    assert.equal(combos[0]?.name, "base");
    assert.equal(new Set(combos.map((c) => c.name)).size, combos.length);
    const orders = combos.map((c) => JSON.stringify(boardFoldRules(boardModelOf(kind, c.state))) + boardRangeOrder(boardModelOf(kind, c.state), ALL_OPEN).join(","));
    assert.ok(new Set(orders).size > 1, `${kind}: 描き分けが変わらない`);
  }
  assert.ok(boardSnapCombos("all").some((c) => c.state.view === "list" && c.state.columns === "groups"));
});
