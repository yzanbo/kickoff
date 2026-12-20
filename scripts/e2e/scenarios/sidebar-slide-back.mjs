// スライド（縦・横）で別のプロジェクトへ移ってから、「要対応だけ × 状態順」（スライドを描かず、要対応の一覧だけを出す）に替えて戻すと、
// スライドの要素が作り直される。戻したあとも、選んでいるプロジェクトのページ（表のページ。inert でないもの）が見えている位置にあることを見る
// （位置合わせが作り直した要素に当たらないと、表のページと見えている位置がずれ、先頭のページが見えたまま操作が裏のページに効く）
import assert from "node:assert/strict";
import { rendererModule } from "../../devtools/cdp.mjs";
import { inSidebar, openSidebar } from "../sidebarView.mjs";

const FORMS = [
  { name: "縦スライド", layout: "rail" },
  { name: "横スライド", layout: "slide" },
];

/** 見えている位置のページ（中心がビューポートの中にあるもの）と、表のページ（inert でないもの）のプロジェクトの ID */
const PAGES = `
  const pages = () => [...document.querySelectorAll(".workspace-track .workspace-page[data-project-id]")];
  const idOf = (el) => (el ? Number(el.dataset.projectId) : null);
  const tablePage = () => idOf(pages().find((p) => !p.inert));
  const shownPage = () => {
    const v = document.querySelector(".workspace-viewport")?.getBoundingClientRect();
    if (!v) return null;
    return idOf(pages().find((p) => {
      const r = p.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return x > v.left && x < v.right && y > v.top && y < v.bottom;
    }));
  };
  // 動き（transform の transition）が終わって、見えている位置のページが表のページになるまで待つ（2 秒で諦めて、いまの値を返す）
  const settled = async () => {
    const t0 = performance.now();
    while (performance.now() - t0 < 2000) {
      if (tablePage() !== null && shownPage() === tablePage()) break;
      await frame();
    }
    return { table: tablePage(), shown: shownPage() };
  };
`;

const viewSettings = JSON.stringify(rendererModule("src/features/sidebar/ui/viewSettings.ts"));
const commands = JSON.stringify(rendererModule("src/features/sidebar/ui/commands.ts"));

export default {
  name: "sidebar-slide-back",
  title: "スライドで別のプロジェクトへ移り、「要対応だけ × 状態順」から戻しても、選んでいるプロジェクトのページが見えている",
  async setup() {},
  async act(ctx) {
    ctx.state.results = [];
    for (const { name, layout } of FORMS) {
      await openSidebar(ctx, { layout });
      const result = await ctx.eval(
        inSidebar(`${PAGES}
        const first = await settled();
        (await import(${commands})).projectMoves.run({ step: 1, wrap: true, vertical: false });
        let t0 = performance.now();
        while (tablePage() === first.table && performance.now() - t0 < 5000) await frame();
        const moved = await settled();
        const { applySidebarView } = await import(${viewSettings});
        applySidebarView({ waitingScope: "only", waitingOrder: "status" });
        t0 = performance.now();
        while (document.querySelector(".workspace-track") && performance.now() - t0 < 5000) await frame();
        const waitingList = !document.querySelector(".workspace-track") && !!document.querySelector(".waiting-inbox");
        applySidebarView({ waitingScope: "top", waitingOrder: "project" });
        t0 = performance.now();
        while (!document.querySelector(".workspace-track") && performance.now() - t0 < 5000) await frame();
        return { first, moved, waitingList, back: await settled() };`),
      );
      ctx.state.results.push({ name, ...result });
    }
  },
  async expect({ state: { results } }) {
    for (const { name, first, moved, waitingList, back } of results) {
      assert.notEqual(moved.table, first.table, `${name}: 次のプロジェクトへ移る`);
      assert.equal(moved.shown, moved.table, `${name}: 移ったあと、表のページが見えている`);
      assert.ok(waitingList, `${name}: 「要対応だけ × 状態順」では、スライドを描かず要対応の一覧だけを出す`);
      assert.equal(back.table, moved.table, `${name}: 戻したあとも、選んでいるプロジェクトは移った先のまま`);
      assert.equal(back.shown, back.table, `${name}: 戻したあと、作り直したスライドで表のページが見えている`);
    }
  },
};
