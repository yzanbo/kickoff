// サイドバーのキーの操作が使う並び（sidebarStores の sidebarRows: 枠・行の表・覚えた開閉から作る）が、いま描いている行の並び
// （DOM の a.chat-row。横スライドの裏と閉じた中を除く）と、見え方の組ごとに同じか。段階の描画の残りを描き、開閉の動きが落ち着いてから比べる。
// 組: snap-all と同じ見え方の組（下書きを置き、読み込み直さずに続けて当てる。開閉を開いた組も）・手動で並べ替えたプロジェクト・
// まとまりと子の行とプロジェクトを閉じた形・子のある行の名前を変えている間・要対応だけ × 状態順で「要対応」の見出しを閉じて状態の見出しを 1 つだけ開いた形・
// アーカイブした子の 3 つの形（アーカイブ済みの子のまとまりを開いた形と閉じた形）
import assert from "node:assert/strict";
import { rendererModule } from "../../devtools/cdp.mjs";
import { draftsStorage, openFolds, OPEN_COMBOS, SIDEBAR_COMBOS_JS } from "../../devtools/sidebarSnaps.mjs";
import { inSidebar, openSidebar } from "../sidebarView.mjs";

const STORES = JSON.stringify(rendererModule("src/features/sidebar/ui/sidebarStores.ts"));
const FOLD = JSON.stringify(rendererModule("src/foundation/ui/hooks/useFold.ts"));

/**
 * 画面の中で、段階の描画の残りを描き、行の並びが落ち着いてから（120ms おきに 3 回続けて同じ）、DOM の並びとモデルの並びを返す（行のキー#チャットの ID）。
 * 残りを描くのは見るたびに頼む（当てた見え方を描き直すと、段階の描画がまた初めから始まるため）
 */
const COMPARE = inSidebar(`
  const stores = await import(${STORES});
  const progressive = await import(${JSON.stringify(rendererModule("src/foundation/ui/hooks/useProgressiveRows.ts"))});
  const dom = () => rows().map((el) => el.closest("[data-row-key]")?.dataset.rowKey + "#" + el.dataset.chatId);
  await frame();
  let last = "", same = 0;
  for (let i = 0; i < 60 && same < 3; i++) {
    progressive.ensureAllRows();
    await new Promise((r) => setTimeout(r, 120));
    const now = JSON.stringify(dom());
    same = now === last ? same + 1 : 0;
    last = now;
  }
  // stale: 画面と別のモジュールの実体を読んでいる（開発版で書き換えて HMR が ?t= 付きの URL を実体にしたあと。開発版を起動し直す）
  return { dom: dom(), model: stores.sidebarRows().map((r) => r.key + "#" + r.chatId), stale: stores.rowTables.values().length === 0 };`);

/** 画面の中で、見え方（state）を当て、開閉（folds: キー → 開くか）を覚えさせる式 */
const apply = (state, folds = {}) => `(async () => {
  (await import(${JSON.stringify(rendererModule("src/features/sidebar/ui/viewSettings.ts"))})).applySidebarView(${JSON.stringify(state)});
  const f = await import(${FOLD});
  for (const [key, open] of Object.entries(${JSON.stringify(folds)})) f.setFold("sidebar", key, open);
  return 1;
})()`;

/** 画面の中で、登録した行の表にある覚えた開閉のキー（まとまりの見出し。入れ子・固定・アーカイブ済みも）を、上から順に集める文 */
const FOLD_KEYS = `
  const stores = await import(${STORES});
  const keys = [];
  const walk = (list) => { for (const b of list) { if (b.view.open.kind === "fold") keys.push(b.view.open.key); walk(b.sections ?? []); if (b.pinned) walk([b.pinned]); if (b.archived) walk([b.archived]); } };`;

export default {
  name: "sidebar-row-order",
  title: "サイドバーのキーの操作が使う並び（行の表と覚えた開閉から作る）は、見え方の組ごとに、描いている行の並びと同じ",
  async setup(ctx) {
    ctx.state.local = draftsStorage(ctx.fixture, (await ctx.api("GET", "/api/status")).database_id);
    // 手動の並びを戻す元の並び（並び順の position の順）
    ctx.state.order = (await ctx.api("GET", "/api/projects")).filter((p) => p.kind === null).sort((a, b) => a.position - b.position).map((p) => p.id);
  },
  async act(ctx) {
    const { fixture: f, state } = ctx;
    const { alpha, beta } = f.projects;
    const hash = `#/projects/${alpha}`;
    const results = (state.results = []);
    const check = async (name) => results.push({ name, ...(await ctx.eval(COMPARE)) });

    // 1. snap-all と同じ見え方の組（読み込み直さずに続けて当てる。替えたときに残った登録も見る）。開閉を開いた組は、組の見え方のまま開閉を開く
    const combos = await ctx.eval(SIDEBAR_COMBOS_JS);
    await openSidebar(ctx, {}, [], hash, state.local);
    for (const { name, state: view } of combos) {
      await ctx.eval(apply(view));
      await check(name);
    }
    const opened = Object.fromEntries(openFolds(f).map((k) => [k, true]));
    for (const name of OPEN_COMBOS) {
      await ctx.eval(apply(combos.find((c) => c.name === name).state, opened));
      await check(`${name}+open`);
    }

    // 2. 手動で並べ替えたプロジェクト（beta を先に。しまった gamma も出す）
    await ctx.api("PUT", "/api/projects/order", { ids: [beta, ...state.order.filter((id) => id !== beta)] });
    await openSidebar(ctx, { layout: "stack", projectOrder: "manual", showArchivedProjects: true }, openFolds(f), hash, state.local);
    await check("手動で並べ替えたプロジェクト（縦並び・しまったプロジェクトも出す）");

    // 3. まとまり（1 つおき）・子の行・プロジェクト beta を閉じた形（縦並びと縦スライド）
    for (const layout of ["stack", "rail"]) {
      await openSidebar(ctx, { layout }, openFolds(f), hash, state.local);
      await ctx.eval(`(async () => {
        ${FOLD_KEYS}
        for (const reg of stores.rowTables.values()) walk(reg.table.buckets);
        const f = await import(${FOLD});
        keys.forEach((key, i) => { if (i % 2 === 0) f.setFold("sidebar", key, false); });
        f.setFold("sidebar", "children:${f.chats.parent}", false);
        f.setFold("sidebar", "p${beta}", false);
        return keys.length;
      })()`);
      await check(`まとまり・子の行・プロジェクトを閉じた形（${layout}）`);
    }

    // 4. 子と孫を開いた親の行の名前を変えている間（その行は並びから外れ、子と孫は残る）
    await openSidebar(ctx, {}, [`children:${f.chats.parent}`, `children:${f.chats.child}`], hash, state.local);
    await ctx.eval(
      inSidebar(`
      const target = rowsOf(${f.chats.parent})[0];
      target.focus();
      key(target, "Enter");
      for (let i = 0; i < 100 && !document.querySelector(".workspaces .chat-row.renaming input"); i++) await frame();
      return Boolean(document.querySelector(".workspaces .chat-row.renaming input"));`),
    );
    await check("子のある親の行の名前を変えている間");
    state.renaming = await ctx.eval(`Boolean(document.querySelector(".workspaces .chat-row.renaming input"))`);
    await ctx.eval(`(() => { const input = document.querySelector(".workspaces .chat-row.renaming input"); input?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); return 1; })()`);

    // 5. 要対応だけ × 状態順: 「要対応」の見出し（waiting:top）を閉じても一覧の代わりはいつも開く。状態の見出しは先頭だけを開く
    await openSidebar(ctx, { waitingOn: true, waitingScope: "only", waitingOrder: "status" }, [], hash, state.local);
    state.statusHeads = await ctx.eval(`(async () => {
      ${FOLD_KEYS}
      walk(stores.rowTables.get("inbox")?.table.buckets ?? []);
      const f = await import(${FOLD});
      f.setFold("sidebar", "waiting:top", false);
      keys.forEach((key, i) => f.setFold("sidebar", key, i === 0));
      return keys.length;
    })()`);
    await check("要対応だけ × 状態順（要対応の見出しを閉じ、状態の見出しは先頭だけ開く）");

    // 6. アーカイブした子の 3 つの形（① 親ごと・② 子がすべて・③ 子の一部）。③ のアーカイブ済みの子のまとまりを閉じた形（開いた形は 1. の base+open）
    const someArchived = `children:${f.chats.someArchivedParent}/archived`;
    await openSidebar(ctx, { showArchivedChats: true }, openFolds(f).filter((k) => k !== someArchived), hash, state.local);
    await check("アーカイブした子の 3 つの形（③ のアーカイブ済みの子を閉じる）");
  },
  async expect({ state: { results, renaming, statusHeads } }) {
    assert.ok(!results.some((r) => r.stale && r.dom.length > 0), "画面と同じ店を読んでいる（開発版で画面のファイルを書き換えたあとなら、開発版を起動し直す）");
    for (const { name, dom, model } of results) assert.deepEqual(model, dom, `${name}: キーの操作が使う並びが、描いている行の並びと同じ`);
    // 比べた並びが空ばかりでない（どの組も同じ空で通ったのではない）
    const empty = results.filter((r) => r.dom.length === 0).map((r) => r.name);
    assert.ok(empty.length < results.length / 4, `行のない組が多すぎる: ${empty.join("・")}`);
    for (const r of results.slice(-6)) assert.ok(r.dom.length > 0, `${r.name}: 行がある`);
    assert.equal(renaming, true, "名前を変えている間に比べた");
    assert.ok(statusHeads >= 2, "状態の見出しが 2 つ以上あり、閉じた見出しと開いた見出しを比べた");
  },
  async cleanup(ctx) {
    if (ctx.state.order) await ctx.api("PUT", "/api/projects/order", { ids: ctx.state.order });
  },
};
