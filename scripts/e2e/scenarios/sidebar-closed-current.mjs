// しまったものを出す縦並びで、全体の検索にしまったプロジェクトのチャットだけが合うと、サイドバーはそのプロジェクトだけを出すが、
// 選んでいるプロジェクトの保存の値（全プロジェクトの画面の ⌘N の作成先）は自動では書き換えない。検索を消すと元のプロジェクトを出し、⌘N も元のプロジェクトに作る
import assert from "node:assert/strict";
import { STORAGE_IMPORTS } from "../../devtools/cdp.mjs";
import { inSidebar, openSidebar, until } from "../sidebarView.mjs";

/** 縦並びの上の、すべてのプロジェクトのチャットを探す欄と、そこに text を入れる関数（React が受ける入力として） */
const SEARCH = `
  const searchInput = () => [...document.querySelectorAll("input")].find((i) => i.placeholder === "すべてのプロジェクトのチャットを検索");
  const typeSearch = (text) => {
    const input = searchInput();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };`;

/** 出しているプロジェクトのページの ID と、選んでいるプロジェクトの保存の値 */
const SHOWN = `
  const shownIds = () => [...document.querySelectorAll(".workspace-stack .workspace-page[data-project-id]")].map((el) => Number(el.dataset.projectId));
  const saved = () => s.readSetting(k.projects.currentProject) ?? null;`;

export default {
  name: "sidebar-closed-current",
  title: "全体の検索にしまったプロジェクトだけが合っても、選んでいるプロジェクトの保存の値と ⌘N の作成先は変わらない",
  async setup() {},
  async act(ctx) {
    const { alpha, gamma } = ctx.fixture.projects;
    // URL にプロジェクトのない全プロジェクトの画面（⌘N の作成先は保存の値）で、しまったものも出す縦並びにする
    await openSidebar(ctx, { layout: "stack", showArchivedProjects: true }, [], "#/projects");
    ctx.state.before = await ctx.eval(`(async () => { ${STORAGE_IMPORTS} return s.readSetting(k.projects.currentProject) ?? null; })()`);
    ctx.state.search = await ctx.eval(
      inSidebar(`${STORAGE_IMPORTS} ${SHOWN} ${SEARCH}
        typeSearch("しまったプロジェクトのチャット");
        ${until(`shownIds().join() === "${gamma}"`, "しまったプロジェクトだけが出る")}
        const during = { shown: shownIds(), saved: saved() };
        typeSearch("");
        ${until(`shownIds().includes(${alpha})`, "検索を消すと元のプロジェクトが出る")}
        searchInput().blur();
        return { during, after: { shown: shownIds(), saved: saved() } };`),
    );
    await ctx.press("n", { meta: true });
    await ctx.waitFor(`location.hash !== "#/projects"`, "⌘N で新しいチャットの画面が開く");
    ctx.state.hash = await ctx.eval(`location.hash`);
  },
  async expect({ fixture, state: { before, search, hash } }) {
    const { alpha, gamma } = fixture.projects;
    assert.equal(before, alpha, "初めは alpha を選んでいる");
    assert.deepEqual(search.during.shown, [gamma], "検索の間は、しまったプロジェクトだけを出す");
    assert.equal(search.during.saved, alpha, "しまったプロジェクトだけを出している間も、保存の値は自動では書き換えない");
    assert.equal(search.after.saved, alpha, "検索を消したあとも、保存の値は元のプロジェクト");
    assert.match(hash, new RegExp(`^#/projects/${alpha}/`), "⌘N は元のプロジェクトに作る");
  },
};
