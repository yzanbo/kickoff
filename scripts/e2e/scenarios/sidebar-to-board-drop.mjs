// サイドバーのチャットの行を、サイドバーと同じ形のキーの落とし先があるボードのレーン・列へ運ぶと、印はボードの重ねた所にだけ出て、サイドバーには出ず残らず、
// 落とすとボードの重ねた所の動きになる。形: サイドバーのタスク別の見出し（キー p<ID>/t:<番号>）とボードのタスクのレーン（同じキー）・
// サイドバーのグループ（キーはグループの ID）とボードのグループの列（同じキー）。タスクにつなぐ所へは落とさない（タスクの記録が残り API では消せない）
import assert from "node:assert/strict";
import { DROP_NAMES, chatUntil, inSidebarDrag, openSidebar } from "../sidebarView.mjs";

/** ボードの見え方（タスクのレーンの中にグループの列） */
const BOARD_LAYOUT = { sort: { key: "active", dir: "desc" }, view: "board", lanes: "task", columns: "groups", archive: "active" };

/** 画面の中で流す式（ドラッグと印の名前の補助のあとに body。lane(名前)・column(レーンの名前, グループの ID)・taskLane はタスクのレーンの名前・sidebarRow(チャットの ID)） */
const inBoth = (body) =>
  inSidebarDrag(`${DROP_NAMES}
    const lane = (name) => [...document.querySelectorAll(".board-main .board-lane")].find((l) => laneName(l) === name);
    const column = (name, groupId) => [...lane(name).querySelectorAll(".board-column")].find((c) => (c.dataset.groupId ?? "none") === String(groupId));
    const taskLane = [...document.querySelectorAll(".board-main .board-lane")].map(laneName).find((n) => n !== "タスクなし");
    const sidebarRow = (id) => rowsOf(id).find((r) => r.closest(".workspace-page"));
    const sidebarMarks = () => dropMarks().filter((el) => el.closest("aside.sidebar")).map(dropName);
    ${body}`);

/** サイドバーのビューを当て、ボードを出して、レーンと列が出るまで待つ */
async function openBoth(ctx, view) {
  const { projects, chats } = ctx.fixture;
  await openSidebar(ctx, { layout: "stack", ...view }, [], `#/projects/${projects.alpha}`, { "kickoff:board:layout-project": JSON.stringify(BOARD_LAYOUT) });
  await ctx.waitFor(`document.querySelectorAll(".board-main .board-lane .board-column").length > 0 && document.querySelector('.board-main .board-card[data-chat-id="${chats.unread}"]')`, "ボードのレーンと列が出る");
}

export default {
  name: "sidebar-to-board-drop",
  title: "サイドバーの行をボードの同じ形のキーのレーン・列へ運ぶと、印も落とした結果もボードのものになる",
  async setup(ctx) {
    const { chats, groups } = ctx.fixture;
    const unread = (await ctx.api("GET", `/api/chats/${chats.unread}`)).chat;
    assert.equal(unread.group_id, groups.research, "運ぶ「未読のチャット」は、はじめは「調べもの」");
    assert.equal(unread.task ?? null, null, "運ぶ「未読のチャット」は、はじめはタスクにつながっていない");
    assert.equal((await ctx.api("GET", `/api/chats/${chats.queued}`)).chat.group_id, null, "運ぶ「送信待ちのあるチャット」は、はじめは No Chat Group");
  },
  async act(ctx) {
    const { chats, groups } = ctx.fixture;
    const s = ctx.state;
    // サイドバーのタスク別: サイドバーのタスクの見出し → ボードのタスクのレーン → その中の「調べもの」の列 → タスクなしのレーンの「直しもの」の列へ落とす
    await openBoth(ctx, { grouping: "task" });
    s.task = await ctx.eval(
      inBoth(`
        const frame0 = [...document.querySelectorAll(".workspaces .sidebar-task-drop")].find((f) => f.querySelector(".status-group-label")?.textContent.trim() !== "タスクなし");
        const d = drag(sidebarRow(${chats.unread}));
        await d.over(frame0);
        const onSidebar = marked();
        const sidebarName = dropName(frame0);
        await d.over(lane(taskLane).firstElementChild);
        const onLane = marked();
        const sidebarOnLane = sidebarMarks();
        await d.over(column(taskLane, ${groups.research}));
        const onColumn = marked();
        await d.over(column("タスクなし", ${groups.fixes}));
        const onNone = marked();
        const sidebarOnNone = sidebarMarks();
        await d.drop(column("タスクなし", ${groups.fixes}));
        return { taskLane, sidebarName, onSidebar, onLane, sidebarOnLane, onColumn, onNone, sidebarOnNone, left: marked() };`),
    );
    s.taskResult = await chatUntil(ctx, chats.unread, (c) => c.group_id === groups.fixes, "「直しもの」へ移る");
    await ctx.api("PATCH", `/api/chats/${chats.unread}`, { group_id: groups.research });
    // サイドバーのグループ別: サイドバーの「直しもの」→ ボードのタスクなしのレーンの「直しもの」の列へ落とす
    await openBoth(ctx, { grouping: "group" });
    s.group = await ctx.eval(
      inBoth(`
        const fixes = [...document.querySelectorAll('.workspaces .workspace-page .custom-group')].find((g) => groupName(g) === "直しもの");
        const d = drag(sidebarRow(${chats.queued}));
        await d.over(fixes);
        const onSidebar = marked();
        await d.over(column("タスクなし", ${groups.fixes}));
        const onColumn = marked();
        const sidebarOnColumn = sidebarMarks();
        await d.drop(column("タスクなし", ${groups.fixes}));
        return { onSidebar, onColumn, sidebarOnColumn, left: marked() };`),
    );
    s.groupResult = await chatUntil(ctx, chats.queued, (c) => c.group_id === groups.fixes, "「直しもの」へ移る");
  },
  async expect({ fixture: { groups, projects }, state: s }) {
    const task = s.task.taskLane;
    assert.deepEqual(s.task.onSidebar, [s.task.sidebarName], "サイドバーのタスクの見出しに重ねると、その見出しだけ");
    assert.match(s.task.sidebarName, new RegExp(`^p${projects.alpha}/task:`), `サイドバーのタスクの見出し（${s.task.sidebarName}）`);
    assert.deepEqual(s.task.onLane, [`lane:${task}`], "ボードのタスクのレーンへ移ると、そのレーンだけ");
    assert.deepEqual(s.task.sidebarOnLane, [], "同じキーのサイドバーの見出しには印が出ず、前の印も残らない");
    assert.deepEqual(s.task.onColumn, [`column:${task}/${groups.research}`, `lane:${task}`], "レーンの中の列では、その列とレーン");
    assert.deepEqual(s.task.onNone, [`column:タスクなし/${groups.fixes}`, "lane:タスクなし"], "タスクなしのレーンの列では、その列とレーンだけ");
    assert.deepEqual(s.task.sidebarOnNone, [], "サイドバーには印が出ない");
    assert.deepEqual(s.task.left, [], "落としたら印は残らない");
    assert.equal(s.taskResult.task ?? null, null, "タスクなしのレーンの列へ落とすと、タスクにはつながらない");
    assert.deepEqual(s.group.onSidebar, [`p${projects.alpha}/group:直しもの`], "サイドバーのグループに重ねると、そのグループだけ");
    assert.deepEqual(s.group.onColumn, [`column:タスクなし/${groups.fixes}`, "lane:タスクなし"], "ボードの同じグループの列へ移ると、その列とレーンだけ");
    assert.deepEqual(s.group.sidebarOnColumn, [], "同じキーのサイドバーのグループには印が出ず、前の印も残らない");
    assert.deepEqual(s.group.left, [], "落としたら印は残らない");
  },
  async cleanup(ctx) {
    const { chats, groups } = ctx.fixture;
    await ctx.api("PATCH", `/api/chats/${chats.unread}`, { group_id: groups.research }).catch(() => {});
    await ctx.api("PATCH", `/api/chats/${chats.queued}`, { group_id: null }).catch(() => {});
  },
};
