// ボードで、同じ受け方の落とし先が 2 つあるとき（2 つのレーン・2 つのレーンにある同じグループの列）、印は重ねた方にだけ出て、落とした結果も重ねた方のものになる。
// 形: タスクのレーンの中のグループの列。カードを 2 つのレーンの見出しへ重ね、もうタスクなしのカードをタスクなしのレーンへ落とすと何も変わらない
// （タスクのレーンが受けると、つないでしまう）。2 つのレーンの「直しもの」の列へ重ね（列の上では列とレーンの両方）、タスクなしのレーンの列へ落とすと、
// タスクにつながずにグループだけを移す。タスクにつなぐ・外すとタスクの記録が残り API では消せないので、つなぐ所へは落とさない
import assert from "node:assert/strict";
import { DROP_NAMES, chatUntil, inSidebarDrag } from "../sidebarView.mjs";

/** ボードの見え方（タスクのレーンの中にグループの列） */
const BOARD_LAYOUT = { sort: { key: "active", dir: "desc" }, view: "board", lanes: "task", columns: "groups", archive: "active" };

/** 画面の中で流す式（ドラッグと印の名前の補助のあとに body。lane(名前)・column(レーンの名前, グループの ID)・card(チャットの ID)・taskLane はタスクのレーンの名前） */
const inBoard = (body) =>
  inSidebarDrag(`${DROP_NAMES}
    const lane = (name) => [...document.querySelectorAll(".board-main .board-lane")].find((l) => laneName(l) === name);
    const column = (name, groupId) => [...lane(name).querySelectorAll(".board-column")].find((c) => (c.dataset.groupId ?? "none") === String(groupId));
    const card = (id) => document.querySelector('.board-main .board-card[data-chat-id="' + id + '"]');
    const taskLane = [...document.querySelectorAll(".board-main .board-lane")].map(laneName).find((n) => n !== "タスクなし");
    ${body}`);

export default {
  name: "board-drop-one-of-two",
  title: "ボードの 2 つの落とし先の片方に重ねると、印も落とした結果も重ねた方のものになる",
  async setup(ctx) {
    const { chats } = ctx.fixture;
    const unread = (await ctx.api("GET", `/api/chats/${chats.unread}`)).chat;
    assert.equal(unread.task ?? null, null, "運ぶ「未読のチャット」は、はじめはタスクにつながっていない");
    const queued = (await ctx.api("GET", `/api/chats/${chats.queued}`)).chat;
    assert.equal(queued.group_id, null, "運ぶ「送信待ちのあるチャット」は、はじめは No Chat Group");
    assert.equal(queued.task ?? null, null, "運ぶ「送信待ちのあるチャット」は、はじめはタスクにつながっていない");
  },
  async act(ctx) {
    const { chats, groups, projects } = ctx.fixture;
    const s = ctx.state;
    await ctx.open(`#/projects/${projects.alpha}`, { "kickoff:board:layout-project": JSON.stringify(BOARD_LAYOUT) });
    await ctx.waitFor(`document.querySelectorAll(".board-main .board-lane .board-column").length > 0 && document.querySelector('.board-main .board-card[data-chat-id="${chats.queued}"]')`, "ボードのレーンと列が出る");
    // 2 つのレーンの見出し（どちらも受ける。タスクなしのレーンは、もうタスクなしのものを空の計画で受ける）→ タスクなしのレーンへ落とす
    s.lanes = await ctx.eval(
      inBoard(`
        const d = drag(card(${chats.unread}));
        await d.over(lane("タスクなし").firstElementChild);
        const onNone = marked();
        await d.over(lane(taskLane).firstElementChild);
        const onTask = marked();
        await d.over(lane("タスクなし").firstElementChild);
        await d.drop(lane("タスクなし").firstElementChild);
        // 落としたあとの書き換え（あれば）が届くまで待つ
        await frame();
        await frame();
        return { taskLane, onTask, onNone };`),
    );
    s.lanesTask = (await ctx.api("GET", `/api/chats/${chats.unread}`)).chat.task ?? null;
    // 2 つのレーンにある同じグループ「直しもの」の列 → タスクなしのレーンの列へ落とす
    s.columns = await ctx.eval(
      inBoard(`
        const d = drag(card(${chats.queued}));
        await d.over(column(taskLane, ${groups.fixes}));
        const onTask = marked();
        await d.over(column("タスクなし", ${groups.fixes}));
        const onNone = marked();
        await d.over(column(taskLane, ${groups.fixes}));
        const back = marked();
        await d.over(column("タスクなし", ${groups.fixes}));
        await d.drop(column("タスクなし", ${groups.fixes}));
        return { onTask, onNone, back };`),
    );
    s.columnsResult = await chatUntil(ctx, chats.queued, (c) => c.group_id === groups.fixes, "「直しもの」へ移る");
  },
  async expect({ fixture: { groups }, state: s }) {
    const task = s.lanes.taskLane;
    assert.deepEqual(s.lanes.onNone, ["lane:タスクなし"], "タスクなしのレーンだけ");
    assert.deepEqual(s.lanes.onTask, [`lane:${task}`], "タスクのレーンだけ（タスクなしのレーンの印は残らない）");
    assert.equal(s.lanesTask, null, "タスクなしのレーンへ落としても、タスクにはつながらない（タスクのレーンは受けない）");
    assert.deepEqual(s.columns.onTask, [`column:${task}/${groups.fixes}`, `lane:${task}`], "タスクのレーンの列の上では、その列とレーンの両方");
    assert.deepEqual(s.columns.onNone, [`column:タスクなし/${groups.fixes}`, "lane:タスクなし"], "タスクなしのレーンの同じグループの列では、その列とレーンだけ");
    assert.deepEqual(s.columns.back, s.columns.onTask, "タスクのレーンの列へ戻ると、またその列とレーンだけ");
    assert.equal(s.columnsResult.task ?? null, null, "タスクなしのレーンの列へ落とすと、タスクにはつながらない");
  },
  async cleanup(ctx) {
    const { chats, projects } = ctx.fixture;
    const linked = (await ctx.api("GET", `/api/chats/${chats.unread}`).catch(() => null))?.chat?.task;
    if (linked) await ctx.api("DELETE", `/api/projects/${projects.alpha}/tasks/${linked.number}/chats/${chats.unread}`).catch(() => {});
    const queuedTask = (await ctx.api("GET", `/api/chats/${chats.queued}`).catch(() => null))?.chat?.task;
    if (queuedTask) await ctx.api("DELETE", `/api/projects/${projects.alpha}/tasks/${queuedTask.number}/chats/${chats.queued}`).catch(() => {});
    await ctx.api("PATCH", `/api/chats/${chats.queued}`, { group_id: null }).catch(() => {});
  },
};
