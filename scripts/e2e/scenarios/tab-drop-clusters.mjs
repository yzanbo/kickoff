// グループ別のタブの列で、タブをまとまりへ運ぶ。同じまとまりの中では入る位置の線が出る。別のグループのまとまりでは枠だけが光り（入る位置は決められない）、
// 落とすとグループが移って、並び順の設定は変わらない。チャットが全部グループに入っているときも、運んでいる間だけ「No Chat Group」のまとまりが出て、落とすとグループから外れる
import assert from "node:assert/strict";
import { STORAGE_IMPORTS } from "../../devtools/cdp.mjs";
import { CHAT_PANEL, clusterTabs, TAB_BARS } from "../chatPanelView.mjs";
import { chatUntil, inSidebarDrag } from "../sidebarView.mjs";

const NO = "No Chat Group";
const OWN = "ベータの組";
const ORDER = `(async () => { ${STORAGE_IMPORTS} return s.readSetting(k.chatList.order); })()`;

/** 画面の中で使う補助の文（names: まとまりの名前の並び・cluster: 名前のまとまり・tabs: まとまりの中のタブ・seen: 入る位置の線の数と、枠の光ったまとまり） */
const CLUSTERS = `
  const clusters = () => [...(${TAB_BARS}[0]?.querySelectorAll(".panel-tab-group") ?? [])];
  const nameOf = (el) => el.querySelector(".panel-tab-cluster-text")?.textContent.trim() ?? "";
  const names = () => clusters().map(nameOf);
  const cluster = (name) => clusters().find((el) => nameOf(el) === name);
  const tabs = (name) => [...cluster(name).querySelectorAll(".panel-tab")];
  const seen = () => ({
    lines: document.querySelectorAll("${CHAT_PANEL} :is(.split-insert-before, .split-insert-after)").length,
    lit: clusters().filter((el) => el.matches(".drop-target")).map(nameOf),
  });`;
const inTabs = (body) => inSidebarDrag(`${CLUSTERS} ${body}`);

/** チャットの画面を開き、タブの列をグループでまとめて、names のまとまりが出るまで待つ */
async function openGrouped(ctx, projectId, chatId, names) {
  await ctx.open(`#/projects/${projectId}/chats/${chatId}`);
  await clusterTabs(ctx, "group");
  await ctx.waitFor(inTabs(`return ${JSON.stringify(names)}.every((name) => names().includes(name));`), `タブの列に ${names.join("・")} のまとまりが出る`);
}

export default {
  name: "tab-drop-clusters",
  title: "タブを別のグループのまとまりへ運ぶと、枠だけが光ってグループが移り、並び順は変わらない（全部グループにあるときは、運ぶ間だけ No Chat Group が出る）",
  async setup(ctx) {
    const { projects, chats } = ctx.fixture;
    ctx.state.own = (await ctx.api("POST", `/api/projects/${projects.beta}/groups`, { name: OWN })).id;
    await ctx.api("PATCH", `/api/chats/${chats.cancelled}`, { group_id: ctx.state.own });
  },
  async act(ctx) {
    const { state } = ctx;
    const { projects, chats, groups } = ctx.fixture;
    // alpha の「調べもの」のタブを、同じまとまりの初めのタブの手前 → 「直しもの」のまとまりへ
    await openGrouped(ctx, projects.alpha, chats.long, ["調べもの", "直しもの"]);
    state.order = await ctx.eval(ORDER);
    state.moved = await ctx.eval(
      inTabs(`
        const [first, second] = tabs("調べもの");
        const id = { "長いチャット（120 回）": ${chats.long}, "未読のチャット": ${chats.unread} }[second.querySelector(".panel-tab-close")?.getAttribute("aria-label").replace(" のタブを閉じる", "")];
        const d = drag(second);
        await d.over(first);
        await d.over(first);
        const same = seen();
        await d.over(cluster("直しもの"));
        const other = seen();
        await d.drop(cluster("直しもの"));
        return { id, same, other };`),
    );
    if (state.moved.id) await chatUntil(ctx, state.moved.id, (c) => c.group_id === groups.fixes, "タブを落としたグループへ移る");
    state.orderAfter = await ctx.eval(ORDER);

    // beta は、チャットが 1 つだけで、グループに入っている
    await openGrouped(ctx, projects.beta, chats.cancelled, [OWN]);
    state.out = await ctx.eval(
      inTabs(`
        const before = names();
        const d = drag(tabs(${JSON.stringify(OWN)})[0]);
        await frame();
        const during = names();
        await d.over(cluster(${JSON.stringify(NO)}));
        const over = seen();
        await d.drop(cluster(${JSON.stringify(NO)}));
        return { before, during, over };`),
    );
    await chatUntil(ctx, chats.cancelled, (c) => c.group_id === null, "グループから外れる");
  },
  async expect({ state: { moved, order, orderAfter, out } }) {
    assert.deepEqual(moved.same, { lines: 1, lit: [] }, "同じまとまりの中では、入る位置の線だけが出る");
    assert.deepEqual(moved.other, { lines: 0, lit: ["直しもの"] }, "別のグループのまとまりでは、枠だけが光る");
    assert.equal(orderAfter, order, "別のグループへ落としても、並び順の設定は変わらない");
    assert.deepEqual(out.before, [OWN], "全部グループにあるとき、ふだんは No Chat Group のまとまりを出さない");
    assert.deepEqual(out.during, [OWN, NO], "運んでいる間は、No Chat Group のまとまりが出る");
    assert.deepEqual(out.over, { lines: 0, lit: [NO] }, "No Chat Group のまとまりの枠が光る");
  },
  async cleanup(ctx) {
    const { chats, groups } = ctx.fixture;
    try {
      if (ctx.state.moved?.id) await ctx.api("PATCH", `/api/chats/${ctx.state.moved.id}`, { group_id: groups.research });
      await ctx.api("PATCH", `/api/chats/${chats.cancelled}`, { group_id: null });
    } finally {
      if (ctx.state.own) await ctx.api("DELETE", `/api/groups/${ctx.state.own}`);
    }
  },
};
