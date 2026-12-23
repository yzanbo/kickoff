import assert from "node:assert/strict";
import { test } from "vitest";
import { filtersByWaiting, navLayout, type NavFacts, type NavLayout, type NavView } from "./navLayoutModel";
import { pageTableId, visibleRows } from "./rowOrderModel";
import { NO_FRAME, projectFold, sidebarFrame } from "./sidebarFrameModel";
import { BASE_ROW_DATA, pageTableOf, standardSidebarView } from "./testing";

const view = (patch: Partial<NavView> = {}): NavView => ({ layout: "stack", waitingOn: false, waitingScope: "top", waitingOrder: "project", ...patch });
const facts = (patch: Partial<NavFacts> = {}): NavFacts => ({ userProjects: true, groupActive: false, visibleUser: true, orderedUser: true, shownCount: 3, archivedCount: 1, searchKeyword: "", ...patch });
const projects = (v: Partial<NavView> = {}, f: Partial<NavFacts> = {}) => {
  const shape = navLayout(view(v), facts(f));
  assert.equal(shape.kind, "projects");
  return shape as Extract<NavLayout, { kind: "projects" }>;
};

/** 要対応の出し方 3 つ（要対応だけは並べ方 2 つとも）と、要対応オフ */
const WAITING_VIEWS: readonly Partial<NavView>[] = [
  { waitingOn: false },
  { waitingOn: true, waitingScope: "top", waitingOrder: "status" },
  { waitingOn: true, waitingScope: "top", waitingOrder: "project" },
  { waitingOn: true, waitingScope: "project", waitingOrder: "status" },
  { waitingOn: true, waitingScope: "only", waitingOrder: "status" },
  { waitingOn: true, waitingScope: "only", waitingOrder: "project" },
];
const LAYOUTS = ["stack", "slide", "rail"] as const;

test("共通だけ: 要対応の出し方・並べ方・プロジェクトの並べ方によらず、共通のページを覚えた開閉のまま出す（閉じていれば閉じたまま）", () => {
  // 共通のページの行の表（決まったデータのプロジェクト 1 を共通として置く）
  const COMMON = 1;
  const { table } = pageTableOf(standardSidebarView(), BASE_ROW_DATA);
  const tableOf = (id: string) => (id === pageTableId(COMMON) ? { table, fold: projectFold(COMMON) } : undefined);
  for (const layout of LAYOUTS) {
    for (const w of WAITING_VIEWS) {
      for (const searchKeyword of ["", "チャット"]) {
        const name = `${layout} ${JSON.stringify(w)} 検索「${searchKeyword}」`;
        // 要対応だけ × プロジェクト別・全体の検索で、共通が並びから外れていても
        const shape = navLayout(view({ layout, ...w }), facts({ userProjects: false, visibleUser: false, orderedUser: false, shownCount: 0, archivedCount: 0, searchKeyword }));
        assert.deepEqual(shape, { kind: "commonOnly" }, name);
        const frame = sidebarFrame(shape, layout, { shown: [], common: COMMON, table: null });
        assert.deepEqual(frame, { pageIds: [COMMON], layout: "stack", tablePage: null, inbox: null, forceOpenProjects: false }, name);
        // 共通を閉じたときは行がひとつも見えず、開いたときは見える
        assert.deepEqual(visibleRows(frame, tableOf, (key) => (key === `p${COMMON}` ? false : null), null), [], `閉じた ${name}`);
        assert.ok(visibleRows(frame, tableOf, (key) => (key === `p${COMMON}` ? true : null), null).length > 0, `開いた ${name}`);
      }
    }
  }
  // 共通もなければ、ページを出さない
  assert.deepEqual(sidebarFrame({ kind: "commonOnly" }, "slide", { shown: [], common: null, table: null }).pageIds, []);
});

test("要対応だけ × 状態順: プロジェクトの一覧の代わりに要対応だけ（グループに合うものがなければ知らせだけ）", () => {
  const only = { waitingOn: true, waitingScope: "only", waitingOrder: "status" } as const;
  for (const layout of LAYOUTS) {
    const shape = navLayout(view({ layout, ...only }), facts());
    assert.deepEqual(shape, { kind: "inbox", groupEmpty: false });
    assert.deepEqual(sidebarFrame(shape, layout, { shown: [1, 2], common: 1, table: 2 }), { ...NO_FRAME, layout, inbox: "list" });
  }
  const groupEmpty = navLayout(view(only), facts({ groupActive: true, visibleUser: false, orderedUser: false }));
  assert.deepEqual(groupEmpty, { kind: "inbox", groupEmpty: true });
  assert.equal(sidebarFrame(groupEmpty, "stack", { shown: [], common: 1, table: null }).inbox, null);
});

test("一覧の上の要対応: 「一覧の上に」のときだけ、並べ方のまま出す（グループに合うものがなければ出さない）", () => {
  assert.equal(projects({ waitingOn: true, waitingScope: "top", waitingOrder: "status" }).topInbox, "status");
  assert.equal(projects({ waitingOn: true, waitingScope: "top", waitingOrder: "project" }).topInbox, "project");
  assert.equal(projects({ waitingOn: false, waitingScope: "top" }).topInbox, null);
  assert.equal(projects({ waitingOn: true, waitingScope: "project" }).topInbox, null);
  assert.equal(projects({ waitingOn: true, waitingScope: "top" }, { groupActive: true, visibleUser: false, orderedUser: false }).topInbox, null);
  // グループで絞っても、合うものがあれば出す（共通は数えない: 利用者のプロジェクトが visible か ordered にあるか）
  assert.equal(projects({ waitingOn: true, waitingScope: "top" }, { groupActive: true, visibleUser: false, orderedUser: true }).topInbox, "project");
});

test("しまったプロジェクトの見出しは縦並びだけで、要対応でプロジェクトを絞っている間は隠す", () => {
  assert.equal(projects({ layout: "stack" }).archivedHead, true);
  assert.equal(projects({ layout: "stack" }, { archivedCount: 0 }).archivedHead, false);
  assert.equal(projects({ layout: "slide" }).archivedHead, false);
  assert.equal(projects({ layout: "stack", waitingOn: true, waitingScope: "only", waitingOrder: "project" }).archivedHead, false);
  assert.equal(projects({ layout: "stack", waitingOn: true, waitingScope: "top" }).archivedHead, true);
});

test("知らせ: グループに合うプロジェクトがないことを要対応より先に、要対応でプロジェクトを絞って 0 件なら要対応がないこと", () => {
  const byWaiting = { waitingOn: true, waitingScope: "only", waitingOrder: "project" } as const;
  assert.equal(projects(byWaiting, { shownCount: 0 }).notice, "waiting");
  assert.equal(projects(byWaiting, { shownCount: 2 }).notice, null);
  assert.equal(projects(byWaiting, { shownCount: 0, groupActive: true, visibleUser: false, orderedUser: false }).notice, "group");
  assert.equal(projects({}, { shownCount: 0 }).notice, null);
  // 全体の検索に合うものがない知らせは縦並びだけ
  assert.equal(projects({ layout: "stack" }, { searchKeyword: "x", shownCount: 0 }).searchEmpty, true);
  assert.equal(projects({ layout: "stack" }, { searchKeyword: "x", shownCount: 1 }).searchEmpty, false);
  assert.equal(projects({ layout: "slide" }, { searchKeyword: "x", shownCount: 0 }).searchEmpty, false);
});

test("閉じたプロジェクトも開いて見せるのは、要対応だけ × プロジェクト別（縦並び・スライドとも）と縦並びの全体の検索", () => {
  const byWaiting = { waitingOn: true, waitingScope: "only", waitingOrder: "project" } as const;
  for (const layout of LAYOUTS) assert.equal(projects({ layout, ...byWaiting }).forceOpen, true, layout);
  assert.equal(filtersByWaiting(view(byWaiting)), true);
  assert.equal(filtersByWaiting(view({ waitingOn: false, waitingScope: "only", waitingOrder: "project" })), false);
  assert.equal(projects({ layout: "stack" }, { searchKeyword: "x" }).forceOpen, true);
  assert.equal(projects({ layout: "slide" }, { searchKeyword: "x" }).forceOpen, false);
  assert.equal(projects({ layout: "stack", waitingOn: true, waitingScope: "top" }).forceOpen, false);
});

test("枠: 縦並びは出しているページの順、スライドは表のページだけを見る。一覧の上の要対応は top", () => {
  const top = { waitingOn: true, waitingScope: "top", waitingOrder: "status" } as const;
  const stack = sidebarFrame(projects({ layout: "stack", ...top }), "stack", { shown: [3, 1, 2], common: 1, table: 2 });
  assert.deepEqual(stack, { pageIds: [3, 1, 2], layout: "stack", tablePage: null, inbox: "top", forceOpenProjects: false });
  const slide = sidebarFrame(projects({ layout: "rail" }), "rail", { shown: [3, 1, 2], common: 1, table: 2 });
  assert.deepEqual(slide, { pageIds: [3, 1, 2], layout: "rail", tablePage: 2, inbox: null, forceOpenProjects: false });
});
