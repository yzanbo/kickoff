import assert from "node:assert/strict";
import { test } from "vitest";
import { isFoldOpen } from "@/foundation/ui/hooks/foldRule";
import type { Chat } from "@shared/chat/types";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { bucketChats, chatListOptions, CHAT_ORDERS } from "@/features/chatList/ui";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { inboxRowTable } from "./inboxRowsModel";
import { pageRowTable, type RowBucket, type RowEntry, type RowTable } from "./rowTableModel";
import { BASE_ROW_DATA, ROW_DATA_VARIANTS, inboxTableOf, pageTableOf, sidebarOrderCombos, standardSidebarView, type RowData } from "./testing";
import type { SidebarViewState } from "./viewSettings";

/** 表のすべての行（子の行・アーカイブ済みの子の行も）を、描く順に、親の行と入ったまとまりと一緒に */
function allRows(table: RowTable): { row: RowEntry; parent: RowEntry | null; bucket: RowBucket }[] {
  const out: { row: RowEntry; parent: RowEntry | null; bucket: RowBucket }[] = [];
  const walkRow = (row: RowEntry, parent: RowEntry | null, bucket: RowBucket) => {
    out.push({ row, parent, bucket });
    for (const child of [...(row.children?.rows ?? []), ...(row.children?.archived.rows ?? [])]) walkRow(child, row, bucket);
  };
  const walkBucket = (b: RowBucket) => {
    if (b.pinned) walkBucket(b.pinned);
    for (const row of b.rows) walkRow(row, null, b);
    for (const s of b.sections ?? []) walkBucket(s);
    if (b.archived) walkBucket(b.archived);
  };
  table.buckets.forEach(walkBucket);
  return out;
}

/** 表のすべてのまとまり（中の階層・固定の小見出し・アーカイブ済みも） */
function allBuckets(table: RowTable): RowBucket[] {
  const out: RowBucket[] = [];
  const walk = (b: RowBucket) => {
    out.push(b);
    if (b.pinned) walk(b.pinned);
    (b.sections ?? []).forEach(walk);
    if (b.archived) walk(b.archived);
  };
  table.buckets.forEach(walk);
  return out;
}

const keys = (table: RowTable) => allRows(table).map((r) => r.row.key);
const view = (patch: Partial<SidebarViewState> = {}): SidebarViewState => ({ ...standardSidebarView(), ...patch });
const page = (patch: Partial<SidebarViewState> = {}, data: Partial<RowData> = {}) => pageTableOf(view(patch), { ...BASE_ROW_DATA, ...data });
const bucketOf = (table: RowTable, key: string) => {
  const found = allBuckets(table).find((b) => b.key === key);
  assert.ok(found, `まとまり ${key} がない`);
  return found;
};
const rowOf = (table: RowTable, key: string) => {
  const found = allRows(table).find((r) => r.row.key === key);
  assert.ok(found, `行 ${key} がない`);
  return found.row;
};

test("状態で絞ると親 → 子 → 孫が親の外にも並び、同じチャットの行もキーは 1 つずつ違う", () => {
  const { table } = page({ grouping: "none" }, { filter: "state" });
  const all: readonly string[] = keys(table);
  for (const key of ["list/6", "list/6/7", "list/6/7/8", "list/7", "list/7/8"]) assert.ok(all.includes(key), key);
  assert.equal(new Set(all).size, all.length);
  // 親の外に 1 行で並ぶ子には子のバッジ、親のない行には付けない
  assert.equal(rowOf(table, "list/7").childMark, true);
  assert.equal(rowOf(table, "list/6").childMark, false);
});

test("要対応「プロジェクト内」で親と子が要対応なら、孫は要対応の置き場に 3 か所・一覧に 1 か所出て、キーは 1 つずつ違う", () => {
  const { table } = page({ waitingOn: true, waitingScope: "project" });
  const eights = keys(table).filter((k) => k.endsWith("/8"));
  assert.deepEqual(eights.sort(), ["list/6/7/8", "waiting/6/7/8", "waiting/7/8", "waiting/8"]);
  assert.equal(new Set(keys(table)).size, keys(table).length);
  // 要対応の行（下の子も）は落とし先にならず、後ろに下書きを置かない
  for (const { row } of allRows(table).filter((r) => r.row.key.startsWith("waiting/"))) {
    assert.equal(row.drop, null, row.key);
    assert.equal(row.draftsAfter.length, 0, row.key);
    assert.equal(row.hide, null, row.key);
  }
});

test("行の落とし先: 一覧の行は並べ替えと子の行、子の行と範囲の外の行は子の行だけ", () => {
  const { table } = page();
  assert.equal(rowOf(table, "list/6").drop, "reorder");
  assert.equal(rowOf(table, "list/6/7").drop, "child");
  assert.equal(rowOf(table, "list/6/7/8").drop, "child");
});

test("子の行のアーカイブ済みは 3 つの形で分かれ方が違う（アーカイブ済みを出すとき）", () => {
  const { table } = page({ showArchivedChats: true, grouping: "none" });
  // ① 親ごとアーカイブ: 分けずにそのまま並べ、子孫の数にアーカイブ済みも数える
  const whole = rowOf(table, "list/10").children;
  assert.deepEqual([whole?.rows.map((r) => r.key), whole?.archived.rows.length, whole?.onlyArchived, whole?.countArchived], [["list/10/11"], 0, false, true]);
  // ② 子がすべてアーカイブ済み: 開閉の行を薄くして分けない
  const only = rowOf(table, "list/12").children;
  assert.deepEqual([only?.rows.map((r) => r.key), only?.archived.rows.length, only?.onlyArchived, only?.countArchived], [["list/12/13"], 0, true, true]);
  // ③ 一部だけ: アーカイブ済みの子だけを children:<ID>/archived（初めは閉じる）に分ける
  const part = rowOf(table, "list/14").children;
  assert.deepEqual([part?.rows.map((r) => r.key), part?.archived.rows.map((r) => r.key), part?.archived.open, part?.countArchived], [["list/14/15"], ["list/14/16"], { kind: "fold", key: "children:14/archived", defaultOpen: false }, false]);
  assert.deepEqual(part?.open, { kind: "fold", key: "children:14", defaultOpen: false });
});

test("アーカイブ済みを出さないときは、アーカイブした子を描かず、子がアーカイブ済みだけの親は子の行を持たない", () => {
  const { table } = page({ showArchivedChats: false, grouping: "none" });
  assert.equal(rowOf(table, "list/12").children, null);
  assert.deepEqual(rowOf(table, "list/14").children?.rows.map((r) => r.key), ["list/14/15"]);
  assert.equal(keys(table).some((k) => k === "list/10"), false);
});

test("グループ別: 固定 → グループ 1 → No Chat Group → グループ 2 の順（No Chat Group はグループの並びの中の位置）で、どれも固定を分けて開閉を覚える", () => {
  const { table } = page({ grouping: "group", showArchivedChats: true });
  assert.deepEqual(table.buckets.map((b) => b.key), ["p1/g1", "p1/ungrouped", "p1/g2"]);
  const g1 = bucketOf(table, "p1/g1");
  assert.deepEqual([g1.view.head, g1.view.splitPinned, g1.view.open], ["fold", true, { kind: "fold", key: "p1/g1", defaultOpen: true }]);
  // 固定したチャットは小見出しへ、まとまりのアーカイブ済みは初めは閉じる
  assert.deepEqual(g1.pinned?.rows.map((r) => r.key), ["list/1"]);
  assert.equal(g1.archived?.view.open.kind === "fold" && g1.archived.view.open.defaultOpen, false);
  // グループの中の行はグループのチップを隠す
  assert.equal(rowOf(table, "list/2").hide, "group");
  const ungrouped = bucketOf(table, "p1/ungrouped");
  assert.deepEqual([ungrouped.view.head, ungrouped.view.main, ungrouped.view.empty], ["fold", false, { open: null, closed: null }]);
});

test("グループ別で No Chat Group に出すものがないときは、案内も行も出さず、見出しだけをドラッグの間に出す", () => {
  // 検索「チャット1」に合うのはグループ 1 のチャットだけ
  const { table } = page({ grouping: "group" }, { filter: "search", archived: false });
  assert.deepEqual(table.buckets.map((b) => b.key), ["p1/g1", "p1/ungrouped"]);
  const ungrouped = bucketOf(table, "p1/ungrouped");
  assert.deepEqual([ungrouped.view.head, ungrouped.view.empty, ungrouped.rows.length], ["dragging", { open: "nothing", closed: "nothing" }, 0]);
});

test("まとめないとき: いちばん外の「固定」は開閉を覚え、見出しの下の一覧はいつも開く。固定の行と要対応の行は項目を隠さない", () => {
  const { table } = page({ grouping: "none", waitingOn: true, waitingScope: "project" });
  assert.deepEqual(table.buckets.map((b) => b.bucket.kind), ["waiting", "all", "pinned", "all", "archived"]);
  const [waiting, drafts, pinned, main] = table.buckets;
  assert.deepEqual([waiting.view.head, waiting.view.open], ["fold", { kind: "fold", key: "waiting:in:1", defaultOpen: true }]);
  // いちばん上の下書き（作成先なし・タスクにつなぐもの。手動の並びでないので行の後ろに置かない）と、固定の下書き
  assert.deepEqual([drafts.view.head, drafts.drafts.map((d) => d.key)], ["bare", ["d1", "d3", "d4"]]);
  assert.deepEqual(pinned.drafts.map((d) => d.key), ["d2"]);
  assert.equal(pinned.view.head, "fold");
  assert.deepEqual([main.view.head, main.view.main, main.view.open], ["none", true, { kind: "always" }]);
  assert.equal(rowOf(table, "list/5").hide, null);
});

test("手動の並びでは、作成先なしの下書きをチャットの行の後ろに置き、まとまりのいちばん上からは除く", () => {
  const { table } = page({ grouping: "group", chatOrder: "manual" });
  assert.deepEqual(rowOf(table, "list/5").draftsAfter.map((d) => d.key), ["d3"]);
  assert.deepEqual(bucketOf(table, "p1/ungrouped").drafts.map((d) => d.key), ["d4"]);
});

test("タスクの状態別: 大グループの見出しに分け、完了は初めは閉じる。番号と状態は行に残し、チャットも下書きもない見出しは出さない", () => {
  const { table } = page({ grouping: "taskState" });
  // 状態のまとまりは、見出しの下の一覧（all）の中の階層
  assert.deepEqual(table.buckets.map((b) => [b.bucket.kind, b.view.head]), [["all", "none"]]);
  const phases = (t: RowTable) => allBuckets(t).filter((b) => b.bucket.kind === "taskPhase");
  const byPhase = new Map(phases(table).map((b) => [b.bucket.taskPhase, b]));
  assert.deepEqual(byPhase.get("done")?.view.open, { kind: "fold", key: "p1/phase:done", defaultOpen: false });
  assert.equal(phases(table).every((b) => b.count + b.drafts.length + (b.pinned?.count ?? 0) > 0 || b.archived !== null), true);
  // 下書きは、送るとつなぐタスクのいまの状態の見出しに 1 回だけ出す（つなぐタスクがなければタスクなし）
  const draftKeys = (b: RowBucket | undefined) => [...(b?.drafts ?? []), ...(b?.pinned?.drafts ?? [])].map((d) => d.key).sort();
  assert.deepEqual([draftKeys(byPhase.get("impl")), draftKeys(byPhase.get(null))], [["d4"], ["d1", "d2", "d3"]]);
  assert.equal(rowOf(table, "list/6").hide, null);
  assert.equal(rowOf(table, "list/6/7").hide, null);
});

test("見出しの下の一覧の案内: チャットのないプロジェクトは「最初のチャットを始める」、共通の枠で 0 件・絞り込みで 0 件なら何も出さない", () => {
  const guides = (patch: Partial<SidebarViewState>, data: Partial<RowData>) => page(patch, data).table.buckets.find((b) => b.view.main)?.view.empty;
  // 開いているとき（まとめないときの一覧はいつも開く）は案内、閉じた「No Chat Group」の中には出さない
  assert.deepEqual(guides({ grouping: "none" }, { empty: "user" }), { open: "start", closed: "nothing" });
  assert.deepEqual(guides({ grouping: "none" }, { empty: "common" }), { open: "nothing", closed: "nothing" });
  assert.deepEqual(guides({ grouping: "none" }, {}), { open: null, closed: null });
  assert.deepEqual(guides({ grouping: "none" }, { filter: "state", drafts: false, archived: false, pinned: false })?.open, null);
});

test("絞り込みの間は覚えた開閉によらず開いて見せる", () => {
  assert.equal(page({}, { filter: "search" }).table.forceOpen, true);
  assert.equal(page().table.forceOpen, false);
  assert.equal(isFoldOpen({ kind: "fold", key: "p1/g1", defaultOpen: true }, false, true), true);
});

test("一覧の上の要対応: 一覧の上にまとめると waiting:top で開閉し、「要対応だけ」で一覧の代わりに出すときは開閉を当てない", () => {
  const top = inboxTableOf("status", "top", BASE_ROW_DATA);
  assert.deepEqual(top.fold, { kind: "fold", key: "waiting:top", defaultOpen: true });
  assert.deepEqual(inboxTableOf("status", "list", BASE_ROW_DATA).fold, { kind: "always" });
  // 状態順は回答待ち → 未読 → 失敗の見出しで、行にプロジェクトの印と子のバッジ（子のときだけ）を付け、子の行は描かない
  assert.deepEqual(top.buckets.map((b) => b.key), ["waiting:needs_input", "waiting:unread", "waiting:failed"]);
  const seven = allRows(top).find((r) => r.row.key === "inbox/7")?.row;
  assert.deepEqual([seven?.project?.id, seven?.childMark, seven?.children, seven?.drop], [1, true, null, null]);
  assert.equal(allRows(inboxTableOf("project", "top", BASE_ROW_DATA)).every((r) => r.row.project === null), true);
});

// ── 進みを塗る行（親 R = 1 → 子 C = 2 → 孫 G = 3。G が作業を頼まれたチャット） ──

const WORKER = 3;
const working = (depth: number, worker = WORKER) => makeChatTask(1, "direct", { state: "implementing", progress: { checked: 6, total: 9, name: "実装 1 のステップ", worker_chat_id: worker, depth } });
const family = (archivedKids = false) => {
  const archived_at = archivedKids ? "2026-11-02T00:00:00Z" : null;
  return [makeChat(1, { task: working(2) }), makeChat(2, { parent_chat_id: 1, task: working(1), archived_at }), makeChat(3, { parent_chat_id: 2, task: working(0), archived_at })];
};
/** direct = 一覧に直に並ぶチャットの ID。hidden = 親の行の下に出さないチャット（アーカイブ済みを隠しているとき） */
function progressTable(chats: readonly Chat[], direct: readonly number[], { hidden = [], waiting = [] }: { hidden?: readonly number[]; waiting?: readonly number[] } = {}): RowTable {
  const pick = (ids: readonly number[]) => chats.filter((c) => ids.includes(c.id));
  const main = bucketChats<PlacedDraft>(pick(direct), { by: [], project: 1, pending: new Set() });
  const buckets = [...(waiting.length > 0 ? main.map((b) => ({ ...b, key: "waiting:in:1", kind: "waiting" as const, chats: pick(waiting) })) : []), ...main];
  return tableOf(buckets, chats.filter((c) => !hidden.includes(c.id)));
}
/** まとまりの表（子の行は、chats の親子から） */
function tableOf(buckets: Parameters<typeof pageRowTable>[0], chats: readonly Chat[]): RowTable {
  const childrenOf = new Map<number, Chat[]>();
  for (const c of chats) if (c.parent_chat_id !== null) childrenOf.set(c.parent_chat_id, [...(childrenOf.get(c.parent_chat_id) ?? []), c]);
  return pageRowTable(buckets, { projectId: 1, layout: { ...page({ grouping: "none" }).page.layout, grouping: "none" }, forceOpen: false, childMark: false, draftsAfter: new Map(), childrenOf, reorderScope: new Map() });
}
/** 塗る所（並びは見ないので名前の順。行はキー、閉じているときに塗る開閉の行は「キー の子」「キー のアーカイブ済み」） */
const filled = (table: RowTable) =>
  allRows(table).flatMap(({ row }) => [...(row.progress ? [row.key as string] : []), ...(row.children?.progress ? [`${row.key} の子`] : []), ...(row.children?.archived.progress ? [`${row.key} のアーカイブ済み`] : [])]).sort();

test("進み: 頼まれたチャットの行と、閉じている間に代わりに出す開閉の行（外から順に）に塗り、親の行には塗らない", () => {
  assert.deepEqual(filled(progressTable(family(), [1])), ["list/1 の子", "list/1/2 の子", "list/1/2/3"]);
});

test("進み: 子の行を出していない（アーカイブ済みを隠した）ときは、出ているいちばん近い先祖の行に塗る", () => {
  assert.deepEqual(filled(progressTable(family(true), [1], { hidden: [2, 3] })), ["list/1"]);
  assert.deepEqual(filled(progressTable(family(), [1], { hidden: [3] })), ["list/1 の子", "list/1/2"]);
});

test("進み: 親の外にも子が並ぶときは、いちばん近い行の側だけが代わりを出し、頼まれたチャットの行はどこに出ても塗る", () => {
  // 状態で絞って R と C だけが並ぶ: R の下の開閉の行には塗らない
  assert.deepEqual(filled(progressTable(family(), [1, 2])), ["list/1/2/3", "list/2 の子", "list/2/3"]);
  assert.deepEqual(filled(progressTable(family(), [1, 3])), ["list/1/2/3", "list/3"]);
});

test("進み: アーカイブ済みに分けた子の中なら、開閉の行と「アーカイブ済み」の見出しの両方が受け持つ", () => {
  const [r, c, g] = family();
  const chats = [r!, c!, { ...g!, archived_at: "2026-11-02T00:00:00Z" }, makeChat(4, { parent_chat_id: 2 })];
  assert.deepEqual(filled(progressTable(chats, [1])), ["list/1 の子", "list/1/2 のアーカイブ済み", "list/1/2 の子", "list/1/2/3"]);
});

test("進み: 作業場所別・タスクの状態別で、親も子もアーカイブ済み（中の階層のアーカイブ済みに並ぶ）でも、開閉の行に塗る", () => {
  const archived = family(true).map((c) => ({ ...c, archived_at: "2026-11-02T00:00:00Z" }));
  for (const grouping of ["none", "group", "worktree", "taskState"] as const) {
    for (const order of CHAT_ORDERS) {
      const sections = bucketChats<PlacedDraft>(archived.slice(0, 1), { ...chatListOptions(grouping, order), project: 1, pending: new Set() });
      // 作業場所別・タスクの状態別のページは、見出しのまとまりを中の階層に持つ 1 つの一覧（pageBuckets）
      const nested = grouping === "worktree" || grouping === "taskState";
      const buckets = nested ? [{ key: "p1", kind: "all" as const, label: "", chats: [], drafts: [], counts: sections[0]!.counts, children: sections }] : sections;
      assert.deepEqual(filled(tableOf(buckets, archived)), ["list/1 の子", "list/1/2 の子", "list/1/2/3"], `${grouping} ${order}`);
    }
  }
});

test("進み: 要対応の置き場と一覧は別々に決め、頼まれたチャットの違うタスクどうしは影響しない", () => {
  assert.deepEqual(filled(progressTable(family(), [1], { waiting: [3] })), ["list/1 の子", "list/1/2 の子", "list/1/2/3", "waiting/3"]);
  const other = [makeChat(11, { task: working(1, 12) }), makeChat(12, { parent_chat_id: 11, task: working(0, 12) }), makeChat(13, { task: working(0, 13) })];
  assert.deepEqual(filled(progressTable(other, [11, 13])), ["list/11 の子", "list/11/12", "list/13"]);
});

test("進み: 一覧の上の要対応の欄は、並んでいるうちでいちばん近い行だけに塗る", () => {
  const top = (ids: readonly number[]) => filled(inboxRowTable(bucketChats<PlacedDraft>(family().filter((c) => ids.includes(c.id)), { by: [], pending: new Set() }), "top", null));
  assert.deepEqual(top([1, 2]), ["inbox/2"]);
  assert.deepEqual(top([1, 2, 3]), ["inbox/3"]);
  assert.deepEqual(top([1]), ["inbox/1"]);
});

// ── 不変条件: 並びに効く見え方のすべての組 × データの軸を 1 つずつ変えたもの ──

test("不変条件 I1・I2・I7・I8・I9 がプロジェクトのページの行の表のどの組でも成り立つ", () => {
  const combos = sidebarOrderCombos();
  assert.ok(combos.length > 1000, `組が少ない: ${combos.length}`);
  for (const combo of combos) {
    for (const data of ROW_DATA_VARIANTS) {
      const name = `${combo.name} / ${JSON.stringify(data)}`;
      const { table, chats } = pageTableOf(combo.state, data);
      const rows = allRows(table);
      const all = rows.map((r) => r.row.key);
      // I1 行のキーは表の中で 1 つずつ違う
      assert.equal(new Set(all).size, all.length, `I1 ${name}`);
      const input = new Set(chats);
      for (const { row, parent, bucket } of rows) {
        // I2 子の行のキーは親の行のキーで始まり、いちばん外の行のキーは置き場（要対応のまとまりなら waiting、ほかは list）で始まる
        const place = bucket.bucket.kind === "waiting" ? "waiting" : "list";
        assert.ok(parent ? row.key === `${parent.key}/${row.chat.id}` : row.key === `${place}/${row.chat.id}`, `I2 ${row.key} ${name}`);
        // I7 要対応の置き場の行は落とし先にならず、子チャットの行は子の行の落とし先だけ
        if (row.key.startsWith("waiting/")) assert.equal(row.drop, null, `I7 ${row.key} ${name}`);
        else if (row.chat.parent_chat_id !== null) assert.equal(row.drop, "child", `I7 ${row.key} ${name}`);
        // I8 表のチャットは入力のチャット
        assert.ok(input.has(row.chat), `I8 ${row.key} ${name}`);
      }
      // I9 同じ入力なら同じ表
      assert.deepEqual(keys(pageTableOf(combo.state, data).table), all, `I9 ${name}`);
    }
  }
});

test("不変条件 I1・I2・I7・I8 が一覧の上の要対応の行の表のどの組でも成り立つ", () => {
  for (const order of ["status", "project"] as const) {
    for (const variant of ["top", "list"] as const) {
      for (const data of ROW_DATA_VARIANTS) {
        const table = inboxTableOf(order, variant, data);
        const rows = allRows(table);
        assert.equal(new Set(rows.map((r) => r.row.key)).size, rows.length);
        for (const { row, parent } of rows) {
          assert.equal(parent, null);
          assert.equal(row.key, `inbox/${row.chat.id}`);
          assert.equal(row.drop, null);
        }
        assert.equal(table.total, rows.length);
      }
    }
  }
});
