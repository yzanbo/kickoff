import assert from "node:assert/strict";
import { test } from "vitest";
import { isFoldOpen, type FoldRule } from "@/foundation/ui/hooks/foldRule";
import type { RowKey } from "./rowKeyModel";
import { focusAfterLoss, pageTableId, rangeOrder, spotOf, stepOrder, stepRow, visibleRows, type FoldReader, type RegisteredRows, type RowTableId, type VisibleRow } from "./rowOrderModel";
import type { RowBucket, RowEntry, RowTable } from "./rowTableModel";
import { NO_FRAME, projectFold, type SidebarFrame } from "./sidebarFrameModel";
import { BASE_ROW_DATA, ROW_DATA_VARIANTS, inboxTableOf, pageTableOf, sidebarOrderCombos, standardSidebarView } from "./testing";
import type { SidebarViewState } from "./viewSettings";

/** 決まったデータのページのプロジェクト（testing.ts の PROJECT） */
const PAGE = 1;
const view = (patch: Partial<SidebarViewState> = {}): SidebarViewState => ({ ...standardSidebarView(), ...patch });
const frame = (patch: Partial<SidebarFrame> = {}): SidebarFrame => ({ ...NO_FRAME, pageIds: [PAGE], ...patch });
const registered = (table: RowTable, id = PAGE): RegisteredRows => ({ table, fold: projectFold(id) });
const tablesOf = (entries: readonly (readonly [RowTableId, RegisteredRows])[]) => {
  const map = new Map(entries);
  return (id: RowTableId) => map.get(id);
};
/** 覚えた開閉（書いていないキーは覚えていない） */
const saved =
  (values: Record<string, boolean> = {}): FoldReader =>
  (key) =>
    values[key] ?? null;
const ALL_OPEN: FoldReader = () => true;
const keysOf = (rows: readonly VisibleRow[]) => rows.map((r) => r.key);
const pageRows = (table: RowTable, fold: FoldReader = saved(), renaming: RowKey | null = null, f: SidebarFrame = frame()) =>
  visibleRows(f, tablesOf([[pageTableId(PAGE), registered(table)]]), fold, renaming);

interface Placed {
  key: RowKey;
  /** 行を包む開閉（いちばん外から。forced = 絞り込みの間は覚えた値によらず開く） */
  folds: { rule: FoldRule; forced: boolean }[];
}

/**
 * 1 ページの表の行を、すべて開いたときに描く順に、行を包む開閉と一緒に並べる（並びの関数と別の形で書く: 見出しのないまとまりは包まず、
 * ドラッグの間だけ出すまとまりは入れず、子の行は親の行のすぐ後ろ、アーカイブ済みの子はその下の開閉にも包まれる）
 */
function placedRows(table: RowTable): Placed[] {
  const out: Placed[] = [];
  const walkRow = (row: RowEntry, folds: Placed["folds"]) => {
    out.push({ key: row.key, folds });
    const kids = row.children;
    if (!kids) return;
    // 子の行の開閉は、絞り込みの間も開いて見せない
    const inner = [...folds, { rule: kids.open, forced: false }];
    kids.rows.forEach((r) => walkRow(r, inner));
    kids.archived.rows.forEach((r) => walkRow(r, [...inner, { rule: kids.archived.open, forced: false }]));
  };
  const walkBucket = (b: RowBucket, folds: Placed["folds"]) => {
    if (b.view.whileDragging) return;
    const inner = b.view.head === "bare" ? folds : [...folds, { rule: b.view.open, forced: table.forceOpen }];
    if (b.pinned) walkBucket(b.pinned, inner);
    b.rows.forEach((r) => walkRow(r, inner));
    (b.sections ?? []).forEach((s) => walkBucket(s, inner));
    if (b.archived) walkBucket(b.archived, inner);
  };
  // ページのチャット一覧そのものも、プロジェクトの開閉に包まれる
  table.buckets.forEach((b) => walkBucket(b, [{ rule: projectFold(PAGE), forced: false }]));
  return out;
}

/** 開閉のキーごとに決まった値を返す読み手（キーの文字から決めるので、組ごとに違うまとまりが閉じる。中を見るためプロジェクトは開く） */
const hashed =
  (closeOdd: boolean): FoldReader =>
  (key) =>
    key === `p${PAGE}` || [...key].reduce((n, c) => n + c.charCodeAt(0), 0) % 2 === (closeOdd ? 0 : 1);

test("見えている行: 閉じたまとまり・子の行の開閉どおりに、描く順で並ぶ", () => {
  const { table } = pageTableOf(view(), BASE_ROW_DATA);
  // 子の行は初めは閉じている
  const first = keysOf(pageRows(table));
  assert.ok(first.includes("list/6") && !first.includes("list/6/7"));
  // 子の行を開くと親の行のすぐ後ろに並び、孫は子の開閉にも従う
  const opened = keysOf(pageRows(table, saved({ "children:6": true })));
  assert.deepEqual(opened.slice(opened.indexOf("list/6"), opened.indexOf("list/6") + 2), ["list/6", "list/6/7"]);
  assert.ok(!opened.includes("list/6/7/8"));
  assert.ok(keysOf(pageRows(table, saved({ "children:6": true, "children:7": true }))).includes("list/6/7/8"));
  // プロジェクトを閉じると何も見えず、強制で開くときは覚えた開閉によらず見える
  assert.deepEqual(pageRows(table, saved({ p1: false })), []);
  assert.deepEqual(keysOf(pageRows(table, saved({ p1: false }), null, frame({ forceOpenProjects: true }))), first);
});

test("名前を変えている行は入れず、その子と孫は入れる", () => {
  const { table } = pageTableOf(view(), BASE_ROW_DATA);
  const all = keysOf(pageRows(table, ALL_OPEN));
  const renaming = keysOf(pageRows(table, ALL_OPEN, "list/6"));
  assert.deepEqual(
    renaming,
    all.filter((k) => k !== "list/6"),
  );
  assert.ok(renaming.includes("list/6/7") && renaming.includes("list/6/7/8"));
});

test("一覧の上の要対応が先、ページは枠の順（登録した順は使わない）。表のないページは飛ばし、スライドは表のページだけ", () => {
  const a = pageTableOf(view(), BASE_ROW_DATA).table;
  const inbox = inboxTableOf("status", "top", BASE_ROW_DATA);
  // 2 と 1 を逆の順に登録しても、枠の順で並ぶ
  const tableOf = tablesOf([
    [pageTableId(2), registered(a, 2)],
    [pageTableId(PAGE), registered(a)],
    ["inbox", { table: inbox, fold: inbox.fold }],
  ]);
  const rows = visibleRows(frame({ pageIds: [PAGE, 9, 2], inbox: "top" }), tableOf, saved(), null);
  const pageKeys = keysOf(pageRows(a));
  const inboxKeys = keysOf(rows).filter((k) => k.startsWith("inbox/"));
  assert.ok(inboxKeys.length > 0);
  assert.deepEqual(keysOf(rows), [...inboxKeys, ...pageKeys, ...pageKeys]);
  // 「要対応 n 件」を閉じると要対応の行は入らない。一覧の代わりに出すときは開閉を当てない
  const closedTop = visibleRows(frame({ pageIds: [], inbox: "top" }), tableOf, saved({ "waiting:top": false }), null);
  assert.deepEqual(closedTop, []);
  const list = inboxTableOf("status", "list", BASE_ROW_DATA);
  const listRows = visibleRows(frame({ pageIds: [], inbox: "list" }), tablesOf([["inbox", { table: list, fold: list.fold }]]), saved({ "waiting:top": false }), null);
  assert.deepEqual(keysOf(listRows), inboxKeys);
  // スライドは表のページだけ（裏のページは inert）
  const slide = visibleRows(frame({ pageIds: [PAGE, 2], layout: "slide", tablePage: 2 }), tableOf, saved(), null);
  assert.deepEqual(keysOf(slide), pageKeys);
  assert.deepEqual(visibleRows(frame({ pageIds: [PAGE, 2], layout: "slide", tablePage: null }), tableOf, saved(), null), []);
});

test("範囲の並びは同じチャットを何度でも、次 / 前の並びは同じチャットの 2 つ目からを除く。行の位置と、行が消えたあとの行き先", () => {
  const rows: VisibleRow[] = [
    { key: "inbox/7", chatId: 7 },
    { key: "list/5", chatId: 5 },
    { key: "list/6", chatId: 6 },
    { key: "list/6/7", chatId: 7 },
  ];
  assert.deepEqual(rangeOrder(rows), [7, 5, 6, 7]);
  assert.deepEqual(stepOrder(rows), [7, 5, 6]);
  assert.equal(spotOf(rows, "list/6/7"), 3);
  assert.equal(spotOf(rows, "list/9"), -1);
  // 同じチャットの行のいちばん上が先（同じキーで描き直された行も含む）
  assert.equal(focusAfterLoss(rows, { chatId: 7, index: 3 }), "inbox/7");
  // なければ消える前と同じ位置、並びより後ろなら最後の行、-1 も最後の行、並びが空なら null
  assert.equal(focusAfterLoss(rows, { chatId: 1, index: 1 }), "list/5");
  assert.equal(focusAfterLoss(rows, { chatId: 1, index: 9 }), "list/6/7");
  assert.equal(focusAfterLoss(rows, { chatId: 1, index: -1 }), "list/6/7");
  assert.equal(focusAfterLoss([], { chatId: 1, index: 0 }), null);
});

test("キーで移る先の行: 2 か所に出るチャットも行ごとに 1 つずつ。移るキーは端で回り込み、選ぶものに足すキーは端で止まる。行にいなければ端から", () => {
  const rows: VisibleRow[] = [
    { key: "inbox/7", chatId: 7 },
    { key: "list/5", chatId: 5 },
    { key: "list/6/7", chatId: 7 },
  ];
  assert.equal(stepRow(rows, 0, 1, true)?.key, "list/5");
  assert.equal(stepRow(rows, 1, 1, true)?.key, "list/6/7");
  assert.equal(stepRow(rows, 2, 1, true)?.key, "inbox/7");
  assert.equal(stepRow(rows, 2, 1, false)?.key, "list/6/7");
  assert.equal(stepRow(rows, 0, -1, true)?.key, "list/6/7");
  assert.equal(stepRow(rows, 0, -1, false)?.key, "inbox/7");
  // 「…」・子の開閉のボタンから（行にいない）は、次で先頭・前で最後
  assert.equal(stepRow(rows, -1, 1, true)?.key, "inbox/7");
  assert.equal(stepRow(rows, -1, -1, false)?.key, "list/6/7");
  assert.equal(stepRow([], -1, 1, true), null);
});

// ── 不変条件: 並びに効く見え方のすべての組 × データの軸を 1 つずつ変えたもの ──

test("不変条件 I3・I4 が、プロジェクトのページのどの組・どの開閉でも成り立つ", () => {
  const combos = sidebarOrderCombos();
  assert.ok(combos.length > 1000, `組が少ない: ${combos.length}`);
  const readers: [string, FoldReader][] = [
    ["すべて開く", ALL_OPEN],
    ["覚えていない", saved()],
    ["半分を閉じる", hashed(true)],
    ["残りの半分を閉じる", hashed(false)],
  ];
  for (const combo of combos) {
    for (const data of ROW_DATA_VARIANTS) {
      const { table } = pageTableOf(combo.state, data);
      const placed = placedRows(table);
      for (const [readerName, reader] of readers) {
        const name = `${combo.name} / ${JSON.stringify(data)} / ${readerName}`;
        const rows = pageRows(table, reader);
        // I3 範囲の並び = 包む開閉がすべて開いている行を、描く順に並べたもの（同じチャットは行ごとに数える）
        const open = (f: Placed["folds"][number]) => isFoldOpen(f.rule, f.rule.kind === "fold" ? reader(f.rule.key) : null, f.forced);
        assert.deepEqual(
          keysOf(rows),
          placed.filter((p) => p.folds.every(open)).map((p) => p.key),
          `I3 ${name}`,
        );
        // I4 次 / 前の並び = 範囲の並びから、同じチャットの 2 つ目からを除いたもの
        const range = rangeOrder(rows);
        assert.deepEqual(
          stepOrder(rows),
          range.filter((id, i) => range.indexOf(id) === i),
          `I4 ${name}`,
        );
      }
    }
  }
});
