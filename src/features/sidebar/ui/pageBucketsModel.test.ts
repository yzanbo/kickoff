import assert from "node:assert/strict";
import { test } from "vitest";
import type { Chat } from "@shared/chat/types";
import { makeChat } from "@shared/chat/testing";
import { makeGroup } from "@shared/groups/testing";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { chatListOptions, draftAnchor } from "@/features/chatList/ui";
import { arrangeBuckets, bucketChats } from "@/features/chatList/ui/testing";
import { keepEmptyBucket, mainRowChats, pageBuckets, pageChats } from "./pageBucketsModel";
import type { RowBucket, RowTable } from "./rowTableModel";
import { BASE_ROW_DATA, ROW_DATA_VARIANTS, copyOrderOf, pageTableOf, sidebarOrderCombos, standardSidebarView, type RowData } from "./testing";
import type { SidebarViewState } from "./viewSettings";

/** 一覧の置き場のいちばん外の行（子の行と要対応の置き場の行は除く）を描く順に、入ったいちばん外のまとまりのキーと一緒に */
function listRows(table: RowTable): { id: number; top: string }[] {
  const out: { id: number; top: string }[] = [];
  for (const top of table.buckets) {
    const walk = (b: RowBucket) => {
      if (b.pinned) walk(b.pinned);
      for (const row of b.rows) if (row.key.startsWith("list/")) out.push({ id: row.chat.id, top: top.key });
      (b.sections ?? []).forEach(walk);
      if (b.archived) walk(b.archived);
    };
    walk(top);
  }
  return out;
}

const view = (patch: Partial<SidebarViewState> = {}): SidebarViewState => ({ ...standardSidebarView(), ...patch });
const isSubsequence = (sub: readonly number[], seq: readonly number[]) => {
  let i = 0;
  for (const x of seq) if (x === sub[i]) i++;
  return i === sub.length;
};

test("グループ別: No Chat Group は覚えた位置（グループ 1 のあと）に、覚えていなければいちばん下に描く。写す並びはどちらもいちばん下", () => {
  const group = view({ grouping: "group", chatOrder: "manual" });
  assert.deepEqual(pageTableOf(group, BASE_ROW_DATA).table.buckets.map((b) => b.key), ["p1/g1", "p1/ungrouped", "p1/g2"]);
  assert.deepEqual(pageTableOf(group, { ...BASE_ROW_DATA, ungrouped: "unset" }).table.buckets.map((b) => b.key), ["p1/g1", "p1/g2", "p1/ungrouped"]);
  // 写す並び（行の並べ替えで保存する並び・下書きの置き場・タブの列）: グループ 1 → グループ 2 → No Chat Group。まとまりの中は固定 → ほか → アーカイブ済み
  const copy = copyOrderOf(group, BASE_ROW_DATA);
  assert.deepEqual(copy.ids, [1, 14, 2, 9, 6, 3, 10, 4, 12, 5]);
  assert.deepEqual(
    [...copy.scope],
    [
      [1, "p1/g1/pinned"],
      [14, "p1/g1"],
      [2, "p1/g1"],
      [9, "p1/g1/archived"],
      [6, "p1/g2"],
      [3, "p1/g2"],
      [10, "p1/g2/archived"],
      [4, "p1/ungrouped/pinned"],
      [12, "p1/ungrouped"],
      [5, "p1/ungrouped"],
    ],
  );
  // 下書きの置き場は写す並びで決める: タブの列でチャット 5・12・6・1 の順に並ぶとき、下書きより前の 2 つは並べ替えると 1・6 で、
  // No Chat Group のチャットはないので、No Chat Group の下書きはまとまりのいちばん上（描く並びなら 1・12 になり、12 の後ろに置いてしまう）
  const groupless = (id: number) => [4, 12, 5].includes(id);
  assert.equal(draftAnchor({ chatIds: [5, 12, 6, 1], before: 2 }, copy.index, groupless), null);
  assert.equal(draftAnchor({ chatIds: [5, 12, 6, 1], before: 3 }, copy.index, groupless), 12);
});

test("まとめない × 状態順: 写す並びは固定 → 状態の順 → アーカイブ済み", () => {
  const copy = copyOrderOf(view({ grouping: "none", chatOrder: "status" }), BASE_ROW_DATA);
  assert.deepEqual(copy.ids, [4, 1, 6, 14, 12, 5, 2, 3, 10, 9]);
  assert.deepEqual([copy.scope.get(4), copy.scope.get(6), copy.scope.get(3), copy.scope.get(9)], ["p1/pinned", "p1/status:needs_input", "p1/status:failed", "p1/archived"]);
});

test("絞り込みで No Chat Group より前のグループが隠れても、No Chat Group はすべてのグループの並びの中の位置に描く（A・B・C で B のあとに置き、C だけ残ると No Chat Group → C）", () => {
  const groups = [makeGroup(1, { name: "A" }), makeGroup(2, { name: "B" }), makeGroup(3, { name: "C" })];
  const chats: Chat[] = [makeChat(1, { group_id: 1 }), makeChat(2, { group_id: 2 }), makeChat(3, { group_id: 3, title: "残る" }), makeChat(4, { title: "残る No Chat Group" })];
  const keysFor = (keyword: string) => {
    const shown = pageChats(chats, [], { matches: (c) => c.title.includes(keyword), stateOf: () => "read", waitingOnly: false, stateFilter: null, showArchived: false });
    const filtering = keyword !== "";
    const split = bucketChats<PlacedDraft>(shown, { pending: new Set(), groupsOf: () => groups, ...chatListOptions("group", "recent"), project: 1, keepEmpty: keepEmptyBucket(filtering) });
    const buckets = arrangeBuckets(split, { at: 2, groupIds: [1, 2, 3] });
    const page = pageBuckets({
      projectId: 1,
      buckets,
      mainRows: mainRowChats(buckets),
      grouping: "group",
      hasGroups: true,
      waitingTop: [],
      topDrafts: [],
      pinnedDrafts: [],
      draftsAfter: new Map(),
      filtering,
      visibleCount: shown.length,
      commonEmpty: false,
    });
    return page.buckets.map((b) => b.key);
  };
  assert.deepEqual(keysFor(""), ["p1/g1", "p1/g2", "p1/ungrouped", "p1/g3"]);
  assert.deepEqual(keysFor("残る"), ["p1/ungrouped", "p1/g3"]);
});

// ── 不変条件: 並びに効く見え方のすべての組 × データの軸を 1 つずつ変えたもの ──

test("不変条件 I5・I6: 写す並びは描く行と同じ分け方で、絞り込みと No Chat Group の位置は描く行だけに効く", () => {
  for (const combo of sidebarOrderCombos()) {
    for (const data of ROW_DATA_VARIANTS) {
      const name = `${combo.name} / ${JSON.stringify(data)}`;
      // 写す並びは絞り込まず No Chat Group の位置も受けないので、比べるのは描く行のうち写す並びにあるチャット（親の外に並べた子は除く）
      const copy = copyOrderOf(combo.state, data);
      const inCopy = new Set(copy.ids);
      const drawnOf = (d: RowData) => {
        const { table } = pageTableOf(combo.state, d);
        return { filtering: table.forceOpen, rows: listRows(table).filter((r) => inCopy.has(r.id)) };
      };
      const drawn = drawnOf(data);
      const ids = drawn.rows.map((r) => r.id);
      // No Chat Group がいちばん下で絞り込んでいなければ、写す並びは描く行と同じ（タブの列の「サイドバーと同じ並び」）
      if (data.ungrouped === "unset" && !drawn.filtering) assert.deepEqual(ids, copy.ids, `I6 ${name}`);
      // I5 絞り込みは行を減らすだけで、並びを変えない
      if (data.filter !== "none") assert.ok(isSubsequence(ids, drawnOf({ ...data, filter: "none" }).rows.map((r) => r.id)), `I5 ${name}`);
      // I6 No Chat Group の位置を替えると、No Chat Group のまとまりの行だけがまとめて動く
      if (data.ungrouped === "between") {
        const unset = drawnOf({ ...data, ungrouped: "unset" }).rows;
        const part = (rows: readonly { id: number; top: string }[], groupless: boolean) => rows.filter((r) => r.top.endsWith("/ungrouped") === groupless).map((r) => r.id);
        assert.deepEqual([part(drawn.rows, false), part(drawn.rows, true)], [part(unset, false), part(unset, true)], `I6 ${name}`);
      }
    }
  }
});
