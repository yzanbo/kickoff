// ほかのウィンドウから運んだチャットは、落とすまで何か分からない。だから、グループに重ねると受ける印を出し、落としたときに、入れられるものはグループへ移し、
// 入れられないもの（子チャットだけを、ほかのプロジェクトのグループへ）は理由を知らせて何も移さない。
// グループから外す落とし先（空の「No Chat Group」の見出し）は、このウィンドウの行と同じく、運んでいる間だけ出す
import assert from "node:assert/strict";
import { DIALOGS, visible } from "../overlayView.mjs";
import { chatUntil, DROP_NAMES, inSidebarDrag, openSidebar } from "../sidebarView.mjs";

const OWN = "ベータの組";
const NONE = "No Chat Group";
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

/** 全部のチャットがグループに入っているプロジェクトで、運んでいる間の空の「No Chat Group」の見出しを見てから、ほかのウィンドウから運んだ chatId をそこへ落とす */
const carryOutOfGroup = (chatId, projectId) =>
  inSidebarDrag(`${DROP_NAMES}
    const named = (name) => [...document.querySelectorAll('.workspaces .workspace-page[data-project-id="${projectId}"] .custom-group')].find((el) => groupName(el) === name);
    const own = () => named(${JSON.stringify(OWN)});
    const none = () => named(${JSON.stringify(NONE)});
    const shown = () => none() !== undefined;
    const row = drag(rowsOf(${chatId})[0]);
    const mine = { grabbed: shown() };
    await frame();
    mine.held = shown();
    await row.over(own());
    mine.over = shown();
    await row.leave();
    mine.outside = shown();
    await row.end();
    mine.ended = shown();
    const other = dragFromOtherWindow([${chatId}]);
    const theirs = { before: shown() };
    await other.over(own());
    theirs.over = shown();
    await other.leave();
    theirs.outside = shown();
    await other.over(own());
    const accepted = await other.over(none());
    const marks = marked();
    await other.drop(none());
    return { mine, theirs, accepted, marks };`);

export default {
  name: "other-window-drop",
  title: "ほかのウィンドウから運んだチャットをグループへ落とすと移り、入れられないものは理由を知らせて何も移さない。グループから外す落とし先も出る",
  async setup(ctx) {
    ctx.state.own = (await ctx.api("POST", `/api/projects/${ctx.fixture.projects.beta}/groups`, { name: OWN })).id;
    await ctx.api("PATCH", `/api/chats/${ctx.fixture.chats.cancelled}`, { group_id: ctx.state.own });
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

    state.out = await ctx.eval(carryOutOfGroup(chats.cancelled, projects.beta));
    await chatUntil(ctx, chats.cancelled, (c) => c.group_id === null, "グループから外れる");
  },
  async expect({ fixture: { projects, chats }, state }) {
    assert.deepEqual(state.moved, { accepted: true, marks: [`p${projects.alpha}/group:直しもの`] }, "重ねたグループの枠だけが光って、受ける");
    assert.deepEqual(state.refused, { accepted: true, marks: [`p${projects.beta}/group:${OWN}`] }, "中身は落とすまで分からないので、子チャットでも受ける印を出す");
    assert.match(state.notice, /子チャット/, "落としたときに、子チャットだけは移せない理由を知らせる");
    assert.deepEqual(state.child, { project_id: projects.alpha, group_id: null, parent_chat_id: chats.parent }, "子チャットは、元のまま");
    assert.deepEqual(
      state.out.mine,
      { grabbed: false, held: false, over: true, outside: true, ended: false },
      "このウィンドウの行は、つかんだだけでは見た目を変えず、重ね始めてから落とすかやめるまで（外へ出しても）、空の見出しを出す",
    );
    assert.deepEqual(state.out.theirs, { before: false, over: true, outside: false }, "ほかのウィンドウから運んだものは、このウィンドウの上にある間だけ、空の見出しを出す");
    assert.deepEqual([state.out.accepted, state.out.marks], [true, [`p${projects.beta}/group:${NONE}`]], "空の見出しに重ねると、そこだけが光って受ける");
  },
  async cleanup(ctx) {
    try {
      await ctx.api("PATCH", `/api/chats/${ctx.fixture.chats.queued}`, { group_id: null });
    } finally {
      if (ctx.state.own) await ctx.api("DELETE", `/api/groups/${ctx.state.own}`);
    }
  },
};
