// 子でないチャットを、開いた親の子の行に重ねると、子の行は受けず、線は親の行（子の行を含む要素の上半分・下半分）に出て、落とすと親の前後に入る。
// 形: No Chat Group の「子チャットのある親チャット」の子を開き、すぐ前にある「送信待ちのあるチャット」を、子の行（親の要素の下半分）へ重ねて落とす
// （同じまとまりの親のないチャットで、親は並べ替えの範囲に入り、親の後ろへ入れると並びが変わる）。
// 落とすと並び順が手動になり、プロジェクトの手動の並びを保存するので、cleanup で、まだ並べていないときと同じ並び（ID の大きい順）を保存し直す
import assert from "node:assert/strict";
import { DROP_NAMES, inSidebarDrag, openSidebar, until } from "../sidebarView.mjs";

/** No Chat Group のいちばん外の行のチャット ID（子の行を除く。固定も含む） */
const TOP_ROWS = `
  const noGroup = () => [...document.querySelectorAll('.workspaces .workspace-page .custom-group')].find((g) => groupName(g) === "No Chat Group");
  const topRows = () => [...noGroup().querySelectorAll("li.chat-row-item")].filter((li) => !li.parentElement.closest("li.chat-row-item")).map((li) => Number(li.dataset.rowKey.split("/").pop()));
`;

export default {
  name: "sidebar-child-row-drop",
  title: "子でないチャットを開いた親の子の行に重ねると、線は親の行に出て、落とすと親の前後に入る",
  async setup(ctx) {
    const { chats } = ctx.fixture;
    assert.equal((await ctx.api("GET", `/api/chats/${chats.child}`)).chat.parent_chat_id, chats.parent, "重ねる子の行は「子チャットのある親チャット」の子");
    assert.equal((await ctx.api("GET", `/api/chats/${chats.queued}`)).chat.parent_chat_id, null, "運ぶ「送信待ちのあるチャット」は親のないチャット");
  },
  async act(ctx) {
    const { chats } = ctx.fixture;
    await openSidebar(ctx, { layout: "stack", grouping: "group" }, [`children:${chats.parent}`]);
    ctx.state.result = await ctx.eval(
      inSidebarDrag(`${DROP_NAMES} ${TOP_ROWS}
        const before = topRows();
        const parentLi = rowsOf(${chats.parent})[0].closest("li.chat-row-item");
        const childLink = parentLi.querySelector('a.chat-row[data-chat-id="${chats.child}"]');
        // 子の行の真ん中が、親の要素（子の行を含む）の下半分にあること
        const p = parentLi.getBoundingClientRect();
        const c = childLink.getBoundingClientRect();
        const lowerHalf = c.top + c.height / 2 > p.top + p.height / 2;
        const d = drag(rowsOf(${chats.queued}).find((r) => r.closest(".workspace-page")));
        await d.over(childLink);
        const onChild = marked();
        const parentKey = parentLi.dataset.rowKey;
        await d.drop(childLink);
        ${until(`topRows().indexOf(${chats.queued}) === topRows().indexOf(${chats.parent}) + 1`, "落としたチャットが親のすぐ後ろに並ぶ")}
        return { before, lowerHalf, onChild, parentKey, after: topRows(), left: marked() };`),
    );
  },
  async expect({ fixture: { chats }, state: { result } }) {
    assert.ok(result.before.indexOf(chats.queued) === result.before.indexOf(chats.parent) - 1, `はじめは、運ぶチャットが親のすぐ前（${result.before.join(",")}）`);
    assert.ok(result.lowerHalf, "子の行は親の要素の下半分にある");
    assert.deepEqual(result.onChild, [`row:${result.parentKey}:after`], "線は親の行の後ろにだけ出る（子の行には出ない）");
    assert.equal(result.after.indexOf(chats.queued), result.after.indexOf(chats.parent) + 1, `落とすと親のすぐ後ろに入る（${result.after.join(",")}）`);
    assert.deepEqual(result.left, [], "落としたら印は残らない");
  },
  async cleanup(ctx) {
    // まだ並べていないチャット（position が null）は ID の大きい順に並ぶので、すべてのチャットをその順で保存し直すと、手動の並びの見え方は元に戻る
    const ids = Object.values(ctx.fixture.chats).sort((a, b) => b - a);
    await ctx.api("PUT", `/api/projects/${ctx.fixture.projects.alpha}/chats/order`, { ids }).catch(() => {});
  },
};
