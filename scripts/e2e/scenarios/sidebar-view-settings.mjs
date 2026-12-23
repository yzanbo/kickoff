// 設定の「サイドバー」で「新しいビュー」の中身を変えると、すぐにサイドバーへ当たる。足したばかりのビューは元のビューと同じ見え方なので、
// 最後に選んだビューがどちらかを画面（useSidebarViews）で渡し忘れると、元のビューを選んでいることになって当たらない（関数のテストだけでは気づけない）
import assert from "node:assert/strict";
import { openSidebar } from "../sidebarView.mjs";

/**
 * 画面の中で使う、設定のダイアログの補助の文。button(text) はその文字のボタン・rowNames() はビューの名前の並び・shown() は「表示中」の印のあるビューの名前・
 * rowsOption(text) は中身の「チャットの行」の選択肢・compact() はサイドバーのチャットが 1 行か
 */
const HELPERS = `
  const dialog = () => document.querySelector("dialog[open] nav[aria-label='設定の項目']")?.closest("dialog");
  const button = (text) => [...(dialog()?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === text);
  const nameOf = (row) => row.querySelector(".manage-list-name").textContent.trim();
  const viewRows = () => [...(dialog()?.querySelectorAll(".sidebar-view-setting") ?? [])];
  const rowNames = () => viewRows().map(nameOf);
  const shown = () => viewRows().filter((row) => row.querySelector(".manage-list-scope")).map(nameOf);
  const rowsOption = (text) => [...(dialog()?.querySelectorAll(".sidebar-view-form [role=radiogroup][aria-label='チャットの行'] button") ?? [])].find((b) => b.textContent.trim() === text);
  const compact = () => document.querySelector(".workspaces").classList.contains("compact");
`;
const inSettings = (expr) => `(() => { ${HELPERS} return ${expr}; })()`;

export default {
  name: "sidebar-view-settings",
  title: "設定で新しいビューの中身を変えると、サイドバーにすぐ当たる（元のビューと同じ見え方に戻しても、表示中は移らない）",
  async setup(ctx) {
    await openSidebar(ctx);
    await ctx.press(",", { meta: true });
    await ctx.waitFor(inSettings(`button("サイドバー")`), "設定のダイアログが開く");
    await ctx.eval(inSettings(`(button("サイドバー").click(), 1)`));
    await ctx.waitFor(inSettings(`button("新しいビュー")`), "設定の「サイドバー」の節が出る");
  },
  async act(ctx) {
    const { state } = ctx;
    state.names = await ctx.eval(inSettings("rowNames()"));
    state.before = await ctx.eval(inSettings("({ shown: shown(), compact: compact() })"));
    await ctx.eval(inSettings(`(button("新しいビュー").click(), 1)`));
    await ctx.waitFor(inSettings(`rowNames().length === ${state.names.length + 1} && rowsOption("1 行")`), "足したビューの中身の欄が出る");
    state.added = await ctx.eval(inSettings("rowNames().at(-1)"));
    state.steps = [];
    for (const [text, compact] of [["1 行", true], ["2 行", false], ["1 行", true]]) {
      await ctx.eval(inSettings(`(rowsOption(${JSON.stringify(text)}).click(), 1)`));
      await ctx.waitFor(inSettings(`rowsOption(${JSON.stringify(text)}).getAttribute("aria-checked") === "true" && compact() === ${compact}`), `サイドバーのチャットが ${text} になる`);
      state.steps.push(await ctx.eval(inSettings("shown()")));
    }
    await ctx.press("Escape");
    await ctx.waitFor(inSettings("!dialog()"), "Esc で設定のダイアログが閉じる");
  },
  async expect({ state }) {
    assert.deepEqual(state.before, { shown: ["標準"], compact: false }, "始めは「標準」（チャットは 2 行）");
    assert.ok(!state.names.includes(state.added), "足したビューには、まだない名前が付く");
    assert.deepEqual(state.steps, [[state.added], [state.added], [state.added]], "中身を変える間、表示中は足したビューのまま");
  },
};
