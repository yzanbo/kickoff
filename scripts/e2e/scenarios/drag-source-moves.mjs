// つかんでいる間に、つかんだ物が別のまとまりへ移る（AI やほかのウィンドウがグループを変える）と、元の物は画面から外れ、ドラッグの終わり（dragend）はその外れた物にだけ届く。
// それでも、離せば、ドラッグの間だけ出すもの（タブの中身の上の透明な覆い = 残ると中身を押せない・運んでいるカードの薄い表示）が消える
import assert from "node:assert/strict";
import { CHAT_PANEL, clusterTabs, tabNamed } from "../chatPanelView.mjs";
import { inSidebarDrag } from "../sidebarView.mjs";

/** ボードの見え方（グループのレーンの中に状態の列） */
const BOARD_LAYOUT = { sort: { key: "active", dir: "desc" }, view: "board", lanes: "group", columns: "state", archive: "active" };
/** タブの中身の上の、ドラッグの間だけ置く覆いの数 */
const COVERS = `document.querySelectorAll("${CHAT_PANEL} .split-drop-cover").length`;
/** ボードの、運んでいるので薄く出しているカードの数 */
const DIMMED = `document.querySelectorAll(".board-main .board-card[data-drag-source]").length`;

/**
 * element（要素を返す式）をつかみ、つかんでいる間だけ出すもの（shown はその数の式）が出てからグループを groupId に変え、元の要素が画面から外れてから離す。
 * 離す前と、離したあとに残った数を返す
 */
async function regroupWhileDragging(ctx, { element, shown, chatId, groupId }) {
  await ctx.waitFor(element, "つかむ物が出る");
  await ctx.eval(inSidebarDrag(`const el = ${element}; window.__held = { el, d: drag(el) }; return 1;`));
  await ctx.waitFor(`${shown} > 0`, "つかんでいる間だけ出すものが出る");
  await ctx.api("PATCH", `/api/chats/${chatId}`, { group_id: groupId });
  await ctx.waitFor(`!window.__held.el.isConnected && ${element}`, "つかんだ物が、別のまとまりに作り直される");
  const held = await ctx.eval(shown);
  // 片付けは離した次の回
  await ctx.eval(inSidebarDrag(`await window.__held.d.end(); delete window.__held; await frame(); return 1;`));
  return { held, left: await ctx.eval(shown) };
}

export default {
  name: "drag-source-moves",
  title: "つかんでいるタブ・カードが、つかんでいる間に別のグループへ移っても、離せば覆いも薄い表示も残らない",
  async setup(ctx) {
    const { chat } = await ctx.api("GET", `/api/chats/${ctx.fixture.chats.long}`);
    ctx.state.group = chat.group_id;
    ctx.state.title = chat.title;
    assert.equal(chat.group_id, ctx.fixture.groups.research, "運ぶ「長いチャット」は、はじめは「調べもの」に入っている");
  },
  async act(ctx) {
    const { state } = ctx;
    const { projects, chats, groups } = ctx.fixture;
    const chatId = chats.long;
    await ctx.open(`#/projects/${projects.alpha}/chats/${chatId}`);
    await clusterTabs(ctx, "group");
    const tab = tabNamed(state.title);
    await ctx.waitFor(`${tab}?.closest("[data-tab-group]")`, "タブが、グループのまとまりに入る");
    state.tab = await regroupWhileDragging(ctx, { element: tab, shown: COVERS, chatId, groupId: groups.fixes });

    await ctx.open(`#/projects/${projects.alpha}`, { "kickoff:board:layout-project": JSON.stringify(BOARD_LAYOUT) });
    const card = `document.querySelector('.board-main .board-lane .board-card[data-chat-id="${chatId}"]')`;
    state.card = await regroupWhileDragging(ctx, { element: card, shown: DIMMED, chatId, groupId: groups.research });
  },
  async expect({ state: { tab, card } }) {
    // held はつかんでいる間（移った先でも出たまま）、left は離したあとに残った数
    assert.deepEqual({ tab, card }, { tab: { held: 1, left: 0 }, card: { held: 1, left: 0 } }, "タブの中身の上の覆いも、カードの薄い表示も、離せば消える");
  },
  async cleanup(ctx) {
    await ctx.api("PATCH", `/api/chats/${ctx.fixture.chats.long}`, { group_id: ctx.state.group });
  },
};
