// グループの API が失敗すると、サイドバーで名前を変えたときに、題と理由の付いたお知らせが出て、見出しの名前は元のまま。
// 失敗は画面の fetch を差し替えて作る（コアには届かないので、決まったデータは変わらない）。お知らせに答えたら fetch を戻す
import assert from "node:assert/strict";
import { ANSWER_HELPER, inSidebar, openSidebar, until } from "../sidebarView.mjs";

/** 名前を変えるグループ（決まったデータの alpha の「調べもの」）と、変えようとする名前・失敗の理由 */
const GROUP = "調べもの";
const NEXT = "変えられない名前";
const REASON = "確かめのための失敗";

export default {
  name: "group-failure-notice",
  title: "サイドバーでグループの名前の変更に失敗すると、お知らせが出て、名前は元のまま",
  async setup(ctx) {
    await openSidebar(ctx, { layout: "stack", grouping: "group" });
  },
  async act(ctx) {
    ctx.state.result = await ctx.eval(
      inSidebar(`${ANSWER_HELPER}
        const page = document.querySelector('.workspaces .workspace-page[data-project-id="${ctx.fixture.projects.alpha}"]');
        const names = () => [...page.querySelectorAll(".custom-group-head .custom-group-name")].map((el) => el.textContent.trim());
        const nameButton = [...page.querySelectorAll(".custom-group-head .custom-group-name")].find((el) => el.textContent.trim() === ${JSON.stringify(GROUP)});
        const before = names();
        const real = window.fetch;
        const failed = [];
        window.fetch = (url, init) => {
          if (!/^\\/api\\/groups\\/\\d+$/.test(String(url))) return real(url, init);
          failed.push(init?.method);
          return Promise.resolve(new Response(JSON.stringify({ error: ${JSON.stringify(REASON)} }), { status: 500, headers: { "content-type": "application/json" } }));
        };
        try {
          nameButton.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, detail: 2 }));
          ${until(`page.querySelector(".custom-group-head input.inline-name")`, "名前の入力欄が出る")}
          const input = page.querySelector(".custom-group-head input.inline-name");
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(NEXT)});
          input.dispatchEvent(new Event("input", { bubbles: true }));
          await frame();
          key(input, "Enter");
          ${until(`document.querySelector("dialog[open] .app-dialog-title")`, "お知らせが出る")}
          const message = document.querySelector("dialog[open] .app-dialog-message")?.textContent.trim() ?? null;
          const title = await answer("OK");
          return { before, failed, title, message, after: names() };
        } finally {
          window.fetch = real;
        }`),
    );
  },
  async expect(ctx) {
    const { before, failed, title, message, after } = ctx.state.result;
    assert.deepEqual(failed, ["PATCH"], "名前の変更を 1 回だけ頼む");
    assert.equal(title, "チャットのグループの名前を変更できませんでした", "お知らせの題");
    assert.equal(message, REASON, "お知らせに、コアの返した理由が出る");
    assert.ok(before.includes(GROUP), `変える前の見出しに「${GROUP}」がある（${before.join("・")}）`);
    assert.deepEqual(after, before, "見出しの名前は元のまま");
    const groups = await ctx.api("GET", `/api/projects/${ctx.fixture.projects.alpha}/groups`);
    assert.equal(groups.find((g) => g.id === ctx.fixture.groups.research)?.name, GROUP, "コアの名前も元のまま");
  },
};
