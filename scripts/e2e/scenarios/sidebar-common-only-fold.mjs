// 利用者のプロジェクトがない（共通だけ）とき、共通のページは要対応の出し方によらず覚えた開閉のまま出て、開閉のボタンで開け閉めできる
// （要対応だけ × プロジェクト別で共通に要対応がなく、並びから外れていても）。決まったデータには利用者のプロジェクトがあるので、
// 消したときにサーバーが送るのと同じ知らせ（project_deleted）を画面にだけ流して共通だけにする（DB は変えない。本の終わりに読み込み直すと戻る）
import assert from "node:assert/strict";
import { rendererModule } from "../../devtools/cdp.mjs";
import { openSidebar, until } from "../sidebarView.mjs";

/** 確かめる見え方（要対応オフと、共通を並びから外す要対応だけ × プロジェクト別） */
const VIEWS = [
  { name: "要対応オフ", view: { waitingOn: false } },
  { name: "要対応だけ × プロジェクト別", view: { waitingOn: true, waitingScope: "only", waitingOrder: "project" } },
];

export default {
  name: "sidebar-common-only-fold",
  title: "共通だけのとき、共通のページは要対応の出し方によらず覚えた開閉のまま出て、開閉のボタンで開け閉めできる",
  async setup(ctx) {
    const projects = await ctx.api("GET", "/api/projects");
    ctx.state.common = projects.find((p) => p.kind === "common").id;
    ctx.state.users = projects.filter((p) => p.kind === null).map((p) => p.id);
    assert.ok(ctx.state.users.length > 0, "消したことにする利用者のプロジェクトがある");
  },
  async act(ctx) {
    const { common, users } = ctx.state;
    const page = `document.querySelector('.workspace-page[data-project-id="${common}"]')`;
    // 共通のページのチャット一覧が開いているか（閉じた Collapse は中身を描かない。ページがなければ null）
    const open = `(() => { const sec = ${page}; return sec ? Boolean(sec.querySelector(":scope > .collapse.open")) : null; })()`;
    const toggle = `${page}.querySelector(".workspace-toggle").click();`;
    ctx.state.results = [];
    for (const { name, view } of VIEWS) {
      await openSidebar(ctx, view);
      const result = await ctx.eval(`(async () => {
        const f = await import(${JSON.stringify(rendererModule("src/foundation/ui/hooks/useFold.ts"))});
        const ev = await import(${JSON.stringify(rendererModule("src/foundation/ui/api/events.ts"))});
        f.setFold("sidebar", "p${common}", false);
        // 利用者のプロジェクトがあるうちに、共通が並びに出ているか（要対応だけ × プロジェクト別で出ていなければ、外れた形を確かめている）
        const listed = ${page} !== null;
        for (const id of ${JSON.stringify(users)}) ev.publishServerEvent({ type: "project_deleted", id });
        ${until(`document.querySelector(".workspace-empty") && ${page}`, "共通だけの形になる")}
        const wait = () => new Promise((r) => setTimeout(r, 300));
        await wait();
        const closed = ${open};
        ${toggle}
        await wait();
        const opened = ${open};
        ${toggle}
        await wait();
        return { listed, closed, opened, reclosed: ${open} };
      })()`);
      ctx.state.results.push({ name, ...result });
    }
  },
  async expect({ state: { results } }) {
    for (const r of results) {
      assert.equal(r.closed, false, `${r.name}: 閉じて覚えた共通のページは閉じて出る`);
      assert.equal(r.opened, true, `${r.name}: 開閉のボタンで開く`);
      assert.equal(r.reclosed, false, `${r.name}: もう一度押すと閉じる`);
    }
    assert.equal(results[1].listed, false, "要対応だけ × プロジェクト別では、共通が並びから外れた形を確かめている（共通に要対応がない）");
  },
};
