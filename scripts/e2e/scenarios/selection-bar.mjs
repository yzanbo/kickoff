// サイドバーで複数選んだチャットを、下の欄の「移動」でグループへ移す。確かめを Esc・キャンセルでやめたときと、全部断られたときは、選んだまま残る
// （選び直さずに、もう一度操作できるように）。移せたら外れる。Esc は本物のキーで押す（ダイアログを閉じるのはブラウザの動きなので、画面の中から送ったキーでは確かめられない）。
// 断るのは画面の fetch を差し替えて作る。親から外すと元へ戻せないので、子チャットを含む組は、確かめでやめるところまでにする
import assert from "node:assert/strict";
import { ANSWER_HELPER, inSidebar, openSidebar, until } from "../sidebarView.mjs";

/** 移す先のグループ（決まったデータの alpha）と、断る理由 */
const GROUP = "調べもの";
const REASON = "確かめのための失敗";

/** 欄の「移動」を押し、移す先のグループを選ぶ（画面の中で使う文） */
const MOVE = `
  const moveTo = async (name) => {
    document.querySelector(".selection-bar-move").click();
    const item = () => [...document.querySelectorAll("[role=menuitem], [role=menuitemradio]")].find((el) => el.textContent.trim() === name);
    ${until("item()", "移す先のグループのメニューが出る")}
    item().click();
  };
  const dialogTitle = () => document.querySelector("dialog[open] .app-dialog-title")?.textContent.trim() ?? null;
`;

/** チャット ids を選ぶ（いま選んでいるものは外してから、⌘ クリックで 1 件ずつ） */
const pick = (ids) =>
  inSidebar(`
    document.querySelector(".selection-bar-clear")?.click();
    await frame();
    for (const id of ${JSON.stringify(ids)}) { click(rowsOf(id)[0], { metaKey: true }); await frame(); }
    return selected();`);

/** いまの様子（開いているダイアログの題と、選んでいるチャット） */
const state = inSidebar(`${MOVE} return { dialog: dialogTitle(), selected: selected() };`);

/** Esc を 1 回だけ押し、押したあとの様子を返す */
async function escape(ctx) {
  await ctx.press("Escape");
  await ctx.eval(inSidebar("await frame(); await frame(); return 1;"));
  return ctx.eval(state);
}

export default {
  name: "selection-bar",
  title: "選択の欄の「移動」は、確かめを Esc・キャンセルでやめても、全部断られても、選んだまま残り、移せたら外れる",
  async setup(ctx) {
    const { chats } = ctx.fixture;
    await openSidebar(ctx, { layout: "stack", grouping: "group" }, [`children:${chats.parent}`]);
  },
  async act(ctx) {
    const { chats } = ctx.fixture;
    const { state: out } = ctx;
    // どれもグループなしのチャット（移す先にもうあるものは送らないので、件数が変わる）
    const withChild = [chats.child, chats.queued].sort((a, b) => a - b);
    const plain = [chats.queued, chats.task].sort((a, b) => a - b);

    // 子チャットを含む組は、親から外す確かめが出る
    out.picked = await ctx.eval(pick(withChild));
    const ask = inSidebar(`${MOVE} await moveTo(${JSON.stringify(GROUP)}); ${until("dialogTitle()", "確かめが出る")} return dialogTitle();`);
    out.asked = await ctx.eval(ask);
    out.afterEscape = await escape(ctx);
    if (out.afterEscape.dialog === null) await ctx.eval(ask);
    await ctx.eval(inSidebar(`${ANSWER_HELPER} return answer("キャンセル");`));
    out.afterCancel = await ctx.eval(state);

    // ふつうのチャットだけなら、確かめは出ない。全部断られると、お知らせが出る
    await ctx.eval(pick(plain));
    out.refused = await ctx.eval(
      inSidebar(`${MOVE}
        const real = window.fetch;
        window.fetch = (url, init) =>
          init?.method === "PATCH" && /^\\/api\\/chats\\/\\d+$/.test(String(url))
            ? Promise.resolve(new Response(JSON.stringify({ error: ${JSON.stringify(REASON)} }), { status: 500, headers: { "content-type": "application/json" } }))
            : real(url, init);
        try {
          await moveTo(${JSON.stringify(GROUP)});
          ${until("dialogTitle()", "お知らせが出る")}
          return dialogTitle();
        } finally {
          window.fetch = real;
        }`),
    );
    out.afterRefused = await escape(ctx);
    if (out.afterRefused.dialog !== null) await ctx.eval(inSidebar(`${ANSWER_HELPER} return answer("OK");`));

    await ctx.eval(pick(plain));
    out.afterMove = await ctx.eval(
      inSidebar(`${MOVE}
        await moveTo(${JSON.stringify(GROUP)});
        ${until(`!document.querySelector(".selection-bar")`, "選択の欄が消える")}
        return { dialog: dialogTitle(), selected: selected() };`),
    );
    out.groups = await Promise.all(plain.map(async (id) => (await ctx.api("GET", `/api/chats/${id}`)).chat.group_id));
    Object.assign(out, { withChild, plain });
  },
  async expect({ fixture, state: out }) {
    assert.deepEqual(out.picked, out.withChild, "子チャットと、ふつうのチャットを選ぶ");
    assert.equal(out.asked, `2 件のチャットを「${GROUP}」へ移しますか？`, "親から外すものがあるので、確かめが出る");
    assert.deepEqual(out.afterEscape, { dialog: null, selected: out.withChild }, "Esc 1 回で確かめが閉じ、選んだまま残る");
    assert.deepEqual(out.afterCancel, { dialog: null, selected: out.withChild }, "キャンセルでも、選んだまま残る");
    assert.equal(out.refused, "2 件は移動できませんでした", "全部断られたら、お知らせが出る");
    assert.deepEqual(out.afterRefused, { dialog: null, selected: out.plain }, "Esc 1 回でお知らせが閉じ、選んだまま残る");
    assert.deepEqual(out.afterMove, { dialog: null, selected: [] }, "移せたら、選択が外れる");
    assert.deepEqual(out.groups, [fixture.groups.research, fixture.groups.research], "2 件とも、選んだグループへ移る");
  },
  async cleanup(ctx) {
    const { chats } = ctx.fixture;
    for (const id of [chats.queued, chats.task]) await ctx.api("PATCH", `/api/chats/${id}`, { group_id: null }).catch(() => {});
  },
};
