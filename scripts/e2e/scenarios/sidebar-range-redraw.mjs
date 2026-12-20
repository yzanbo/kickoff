// 同じチャットがサイドバーの 2 か所に出るとき（一覧の上の要対応と一覧）、2 つ目の行を範囲の起点にしてから、その行が描き直されても
// （チャットを別のグループへ移すと、グループのまとまりごとに行の要素が作り直される）、Shift の範囲は描き直された同じ行から始まる
// （同じチャットの最初の行（一覧の上の要対応）からにならない）
import assert from "node:assert/strict";
import { inSidebar, openSidebar, until } from "../sidebarView.mjs";

export default {
  name: "sidebar-range-redraw",
  title: "範囲の起点にした行が描き直されても、Shift の範囲は描き直された同じ行から始まる",
  async setup(ctx) {
    const { chat } = await ctx.api("GET", `/api/chats/${ctx.fixture.chats.unread}`);
    assert.equal(chat.group_id, ctx.fixture.groups.research, "動かすチャットは、はじめは「調べもの」");
  },
  async act(ctx) {
    const { chats, groups } = ctx.fixture;
    await openSidebar(ctx, { grouping: "group" });
    // ⌘ で一覧の行（同じチャットの 2 つ目の行）を起点にし、描き直されたかを見分ける印を付ける
    ctx.state.before = await ctx.eval(
      inSidebar(`
        const target = rowsOf(${chats.unread}).at(-1);
        target.dataset.e2eAnchor = "1";
        click(target, { metaKey: true });
        await frame();
        return { count: rowsOf(${chats.unread}).length, picked: selected() };`),
    );
    // 別のグループへ移す（グループのまとまりが替わり、行の要素が作り直される）
    await ctx.api("PATCH", `/api/chats/${chats.unread}`, { group_id: groups.fixes });
    ctx.state.after = await ctx.eval(
      inSidebar(`
        ${until(`rowsOf(${chats.unread}).length >= 2 && !document.querySelector("[data-e2e-anchor]")`, "起点の行が描き直される")}
        const target = rowsOf(${chats.unread}).at(-1);
        const all = rows();
        const prev = all[all.indexOf(target) - 1];
        click(prev, { shiftKey: true });
        await frame();
        return { picked: selected(), expected: [...new Set([target, prev].map((el) => Number(el.dataset.chatId)))].sort((a, b) => a - b) };`),
    );
  },
  async expect({ state: { before, after } }) {
    assert.ok(before.count >= 2, `チャットが 2 か所以上に出る（${before.count} か所）`);
    assert.equal(before.picked.length, 1, "⌘ で起点の行だけを選ぶ");
    assert.deepEqual(after.picked, after.expected, "Shift ＋クリックの範囲は、描き直された起点の行からすぐ上の行まで");
  },
  async cleanup(ctx) {
    await ctx.api("PATCH", `/api/chats/${ctx.fixture.chats.unread}`, { group_id: ctx.fixture.groups.research }).catch(() => {});
  },
};
