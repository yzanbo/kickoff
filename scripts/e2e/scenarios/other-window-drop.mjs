// ほかのウィンドウから運んだチャットは、落とすまで何か分からない。だから、グループに重ねると受ける印を出し、落としたときに、入れられるものはグループへ移し、
// 入れられないもの（子チャットだけを、ほかのプロジェクトのグループへ）は理由を知らせて何も移さない
import assert from "node:assert/strict";
import { DIALOGS, visible } from "../overlayView.mjs";
import { chatUntil, DROP_NAMES, inSidebarDrag, openSidebar } from "../sidebarView.mjs";

const OWN = "ベータの組";
const NOTICE = visible("dialog.app-dialog:modal");

/** ほかのウィンドウから chatId を運んできて、プロジェクトのグループ name に重ね、落とす（重ねたときに受けたかと、出ていた印を返す） */
const dropOnGroup = (chatId, projectId, name) =>
  inSidebarDrag(`${DROP_NAMES}
    const group = [...document.querySelectorAll('.workspaces .workspace-page[data-project-id="${projectId}"] .custom-group')].find((el) => groupName(el) === ${JSON.stringify(name)});
    const d = dragFromOtherWindow([${chatId}]);
    const accepted = await d.over(group);
    const marks = marked();
    await d.drop(group);
    return { accepted, marks };`);

export default {
  name: "other-window-drop",
  title: "ほかのウィンドウから運んだチャットをグループへ落とすと移り、入れられないものは理由を知らせて何も移さない",
  async setup(ctx) {
    ctx.state.own = (await ctx.api("POST", `/api/projects/${ctx.fixture.projects.beta}/groups`, { name: OWN })).id;
    await openSidebar(ctx, { layout: "stack", grouping: "group" });
  },
  async act(ctx) {
    const { state } = ctx;
    const { projects, chats, groups } = ctx.fixture;
    state.moved = await ctx.eval(dropOnGroup(chats.queued, projects.alpha, "直しもの"));
    await chatUntil(ctx, chats.queued, (c) => c.group_id === groups.fixes, "落としたグループへ移る");

    state.refused = await ctx.eval(dropOnGroup(chats.child, projects.beta, OWN));
    await ctx.waitFor(NOTICE, "移せない理由の知らせが出る");
    state.notice = await ctx.eval(`${NOTICE}.textContent.replace(/\\s+/g, " ").trim()`);
    await ctx.press("Escape");
    await ctx.waitFor(`${DIALOGS}.length === 0`, "知らせが閉じる");
    const { project_id, group_id, parent_chat_id } = (await ctx.api("GET", `/api/chats/${chats.child}`)).chat;
    state.child = { project_id, group_id, parent_chat_id };
  },
  async expect({ fixture: { projects, chats }, state }) {
    assert.deepEqual(state.moved, { accepted: true, marks: [`p${projects.alpha}/group:直しもの`] }, "重ねたグループの枠だけが光って、受ける");
    assert.deepEqual(state.refused, { accepted: true, marks: [`p${projects.beta}/group:${OWN}`] }, "中身は落とすまで分からないので、子チャットでも受ける印を出す");
    assert.match(state.notice, /子チャット/, "落としたときに、子チャットだけは移せない理由を知らせる");
    assert.deepEqual(state.child, { project_id: projects.alpha, group_id: null, parent_chat_id: chats.parent }, "子チャットは、元のまま");
  },
  async cleanup(ctx) {
    try {
      await ctx.api("PATCH", `/api/chats/${ctx.fixture.chats.queued}`, { group_id: null });
    } finally {
      if (ctx.state.own) await ctx.api("DELETE", `/api/groups/${ctx.state.own}`);
    }
  },
};
