// ボードの範囲の選択が使う並び（boardStores の boardRange: 描き分けのモデルと覚えた開閉から作る）が、いま描いているカード・行の並び
// （DOM の .board-main [data-chat-id]。inert と閉じた中を除く）と、描き分けの組ごとに同じか。段階の描画の残りを描き、並びが落ち着いてから比べる。
// 組: プロジェクトのボードと全プロジェクトのボードの描き分けのすべての組（表示 × レーン × 列の分け方。board/ui/testing.ts の boardLayoutCombos）を、
// アーカイブ済みも出して、開閉の 2 つの形（初めの開閉・アーカイブ済みをすべて開いてレーンを 1 つおきに閉じた形）で見る。
// グループの列とグループのレーンの組は、No Chat Group の位置を覚えた形でも見る。下書きも置く（作成先は alpha）
import assert from "node:assert/strict";
import { rendererModule, STORAGE_IMPORTS } from "../../devtools/cdp.mjs";
import { draftsStorage } from "../../devtools/sidebarSnaps.mjs";

const module = (file) => JSON.stringify(rendererModule(file));
const STORES = module("src/features/board/ui/boardStores.ts");
const RANGE = module("src/features/board/ui/boardRangeModel.ts");
const LAYOUT = module("src/features/board/ui/layout.ts");

/** 2 つのボード（place: 開閉を覚える場所。範囲の並びもこの名前で読む） */
const BOARDS = [
  { kind: "project", place: (f) => `board:kanban:${f.projects.alpha}`, hash: (f) => `#/projects/${f.projects.alpha}`, key: "kickoff:board:layout-project", setting: "layoutProject" },
  { kind: "all", place: () => "board:kanban:all", hash: () => "#/", key: "kickoff:board:layout-all", setting: "layoutAll" },
];

/** 画面の中で、組で当てる見え方（アーカイブ済みも出す）を作る式（layout は layout.ts を読んだもの） */
const viewOf = (kind, state) => `({ ...layout.DEFAULT_BOARD_VIEW[${JSON.stringify(kind)}], ...${JSON.stringify(state)}, archive: "all" })`;

/**
 * 画面の中で、段階の描画の残りを描き、カードの並びが落ち着いてから（読み込み中でなく、120ms おきに 3 回続けて同じ）、DOM の並びとモデルの並びを返す。
 * 残りを描くのは見るたびに頼む（見え方を替えて描き直すと、段階の描画がまた初めから始まるため）
 */
const compare = (place) => `(async () => {
  const stores = await import(${STORES});
  const progressive = await import(${module("src/foundation/ui/hooks/useProgressiveRows.ts")});
  const dom = () => [...document.querySelectorAll(".board-main [data-chat-id]")].filter((el) => !el.closest("[inert]") && !el.closest(".collapse:not(.open)")).map((el) => Number(el.dataset.chatId));
  let last = "", same = 0;
  for (let i = 0; i < 80 && same < 3; i++) {
    progressive.ensureAllRows();
    await new Promise((r) => setTimeout(r, 120));
    const now = document.querySelector(".board-main .board-loading") ? "loading" : JSON.stringify(dom());
    same = now === last && now !== "loading" ? same + 1 : 0;
    last = now;
  }
  // stale: 画面と別のモジュールの実体を読んでいる（開発版で書き換えて HMR が ?t= 付きの URL を実体にしたあと。開発版を起動し直す）
  return { dom: dom(), model: stores.boardRange(${JSON.stringify(place)}), stale: stores.boardModels.values().length === 0 };
})()`;

/** 画面の中で、見え方を当て、覚えた No Chat Group の位置（projects: プロジェクトの ID。spot: 前にあるグループの ID。null は覚えていない）を書き、描き分けの形を返す式 */
const apply = (board, state, projects, spot) => `(async () => {
  ${STORAGE_IMPORTS}
  const layout = await import(${LAYOUT});
  for (const id of ${JSON.stringify(projects)}) s.writeSetting(k.groups.ungroupedAt(id), ${JSON.stringify(spot)});
  const view = ${viewOf(board.kind, state)};
  s.writeSetting(k.board.${board.setting}, view);
  const shape = layout.boardLayout(view, ${JSON.stringify(board.kind)});
  return { groups: shape.byGroup || (shape.laneSplit && shape.lanes === "group") };
})()`;

/**
 * 画面の中で、いまのモデルにある覚えた開閉（レーン・アーカイブ済み）を書く式。form: initial = 初めの値のまま覚えさせる /
 * opened = アーカイブ済みをすべて開き、レーンを 1 つおきに閉じる（先頭は開く）。描き直してから書くので、先に compare で落ち着くのを待つ
 */
const setFolds = (place, form) => `(async () => {
  ${STORAGE_IMPORTS}
  const stores = await import(${STORES});
  const range = await import(${RANGE});
  const model = stores.boardModels.get(${JSON.stringify(place)});
  if (!model) return 0;
  const lanes = new Set(model.kind === "kanban" && model.sections ? model.sections.flatMap((s) => s.lanes.map((lane) => lane.open.key)) : []);
  let lane = 0;
  for (const rule of range.boardFoldRules(model)) {
    if (rule.kind !== "fold") continue;
    const open = ${JSON.stringify(form)} === "initial" ? rule.defaultOpen : lanes.has(rule.key) ? lane++ % 2 === 0 : true;
    f.setFold(${JSON.stringify(place)}, rule.key, open);
  }
  return 1;
})()`;

export default {
  name: "board-card-order",
  title: "ボードの範囲の選択が使う並び（描き分けのモデルと覚えた開閉から作る）は、描き分けの組ごとに、描いているカード・行の並びと同じ",
  async setup(ctx) {
    ctx.state.local = draftsStorage(ctx.fixture, (await ctx.api("GET", "/api/status")).database_id);
  },
  async act(ctx) {
    const { fixture: f, state } = ctx;
    const projects = Object.values(f.projects);
    const results = (state.results = []);
    for (const board of BOARDS) {
      const place = board.place(f);
      const combos = await ctx.eval(`(async () => (await import(${module("src/features/board/ui/testing.ts")})).boardLayoutCombos(${JSON.stringify(board.kind)}))()`);
      // 初めの組の見え方（アーカイブ済みも出す）で開き、読み込み直さずに続けて当てる（替えたときに残った登録も見る）
      const first = await ctx.eval(`(async () => { const layout = await import(${LAYOUT}); return ${viewOf(board.kind, combos[0].state)}; })()`);
      await ctx.open(board.hash(f), { ...state.local, [board.key]: JSON.stringify(first) });
      await ctx.waitFor(`document.querySelectorAll(".board-main [data-chat-id]").length > 0`, "ボードのカードが出る", { timeoutMs: 15000 });
      for (const { name, state: view } of combos) {
        const { groups } = await ctx.eval(apply(board, view, projects, null));
        // No Chat Group の位置: 覚えていない形と、グループの効く組では 1 つ目のグループの後ろに覚えた形
        for (const spot of groups ? [null, [f.groups.research]] : [null]) {
          if (spot) await ctx.eval(apply(board, view, projects, spot));
          const label = `${board.kind}:${name}${spot ? "+No Chat Group を覚えた" : ""}`;
          await ctx.eval(compare(place));
          await ctx.eval(setFolds(place, "initial"));
          results.push({ name: `${label}・初めの開閉`, ...(await ctx.eval(compare(place))) });
          await ctx.eval(setFolds(place, "opened"));
          results.push({ name: `${label}・アーカイブ済みを開きレーンを 1 つおきに閉じる`, ...(await ctx.eval(compare(place))) });
        }
      }
    }
  },
  async expect({ state: { results } }) {
    assert.ok(results.length > 100, `組を回した（${results.length} 組）`);
    for (const { name, dom, model, stale } of results) {
      assert.ok(!stale, `${name}: 画面と同じモジュールの店を読む（開発版を起動し直す）`);
      assert.deepEqual(model, dom, `${name}: 範囲の並び（モデル）が、描いている並びと同じ`);
    }
    // カードのない組ばかりでは比べたことにならない（どの形も少なくとも 1 つの組でカードを描く）
    assert.ok(results.filter((r) => r.dom.length > 0).length > results.length / 2, "半分より多くの組でカードを描いている");
  },
};
