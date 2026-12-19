// チャットを運んで落とし先から落とし先へ重ね替えると、印はいまの dragover で受けた落とし先にだけ出て、前に重ねた落とし先の印は残らない。
// 形: サイドバーで運んでいる行そのもの（グループが受ける）から同じグループのほかの行へ（行の線だけ）・ほかのプロジェクトのチャットをページからグループへ
// （グループだけ。グループは外へ渡さない）・ボードのタスクのレーンの中のグループの列（列の上では列とレーンの両方、レーンの見出しではレーンだけ）
import assert from "node:assert/strict";
import { inSidebarDrag, openSidebar } from "../sidebarView.mjs";

/** 印の出ている要素を読める形にする（グループ: 中の最初の行・ページ: プロジェクト・行: チャットと位置・ボードのレーン・列） */
const DESCRIBE = `
  const firstRow = (el) => el.querySelector("a.chat-row[data-chat-id], .board-card[data-chat-id]")?.dataset.chatId ?? "-";
  const desc = (el) =>
    el.matches(".workspace-page") ? "page:" + el.dataset.projectId
    : el.matches(".custom-group") ? "group:" + firstRow(el)
    : el.matches("li.chat-row-item") ? "row:" + el.querySelector("a.chat-row").dataset.chatId + ":" + el.dataset.drop
    : el.matches(".board-lane") ? "lane"
    : el.matches(".board-column") ? "column:" + (el.dataset.groupId ?? "none")
    : el.className;
  const marked = () => dropMarks().map(desc);
  // ページの中の行（要対応の行は上の欄にも出るので除く）
  const pageRow = (id) => rowsOf(id).find((r) => r.closest(".workspace-page"));
`;

/** ボードの見え方（タスクのレーンの中にグループの列） */
const BOARD_LAYOUT = { sort: { key: "active", dir: "desc" }, view: "board", lanes: "task", columns: "groups", archive: "active" };

export default {
  name: "drop-marks-move",
  title: "落とし先から落とし先へ重ね替えると、前に重ねた落とし先の印は残らない",
  async setup() {},
  async act(ctx) {
    const { projects, chats } = ctx.fixture;
    await openSidebar(ctx, { layout: "stack", grouping: "group" });
    // 運んでいる行そのもの → 同じグループのほかの行（落としても並びが変わらない位置を避け、線の出る位置を探す）
    ctx.state.rows = await ctx.eval(
      inSidebarDrag(`${DESCRIBE}
        const from = pageRow(${chats.unread});
        const group = from.closest(".custom-group");
        const d = drag(from);
        await d.over(from);
        const onSelf = marked();
        const selfIsGroup = dropMarks().length === 1 && dropMarks()[0] === group;
        const other = [...group.querySelectorAll("a.chat-row[data-chat-id]")].find((r) => r.dataset.chatId !== "${chats.unread}" && !r.closest("[inert]"));
        let onOther = [];
        for (const frac of [0.2, 0.8]) {
          await d.over(other, frac);
          onOther = marked();
          if (other.closest("li.chat-row-item").dataset.drop) break;
        }
        await d.end();
        return { onSelf, selfIsGroup, onOther, other: other.dataset.chatId, left: marked() };`),
    );
    // ほかのプロジェクト（beta）のチャット → alpha のページ → alpha のグループ「調べもの」
    ctx.state.foreign = await ctx.eval(
      inSidebarDrag(`${DESCRIBE}
        const from = pageRow(${chats.cancelled});
        const page = document.querySelector('.workspaces .workspace-page[data-project-id="${projects.alpha}"]');
        const group = pageRow(${chats.unread}).closest(".custom-group");
        const d = drag(from);
        await d.over(page);
        const onPage = marked();
        await d.over(group);
        const onGroup = marked();
        await d.end();
        return { onPage, onGroup, left: marked() };`),
    );
    // ボード: 「タスクなし」のレーンのカードを、タスクのレーンの中のグループの列 → レーンの見出し → 列へ
    await ctx.open(`#/projects/${projects.alpha}`, { "kickoff:board:layout-project": JSON.stringify(BOARD_LAYOUT) });
    await ctx.waitFor(`document.querySelectorAll(".board-main .board-lane .board-column").length > 0 && document.querySelector('.board-main .board-card[data-chat-id="${chats.unread}"]')`, "ボードのレーンと列が出る");
    ctx.state.board = await ctx.eval(
      inSidebarDrag(`${DESCRIBE}
        const card = document.querySelector('.board-main .board-card[data-chat-id="${chats.unread}"]');
        const lane = [...document.querySelectorAll(".board-main .board-lane")].find((l) => l !== card.closest(".board-lane") && l.querySelector(".board-column"));
        const column = lane.querySelector(".board-column");
        const d = drag(card);
        await d.over(column);
        const onColumn = marked().sort();
        await d.over(lane.firstElementChild);
        const onHead = marked().sort();
        await d.over(column);
        const back = marked().sort();
        await d.end();
        return { onColumn, onHead, back, column: column.dataset.groupId ?? "none", left: marked() };`),
    );
  },
  async expect({ fixture, state: { rows, foreign, board } }) {
    assert.ok(rows.selfIsGroup, `運んでいる行そのものの上では、グループの枠だけ（${rows.onSelf.join(" ")}）`);
    assert.equal(rows.onOther.length, 1, `ほかの行に重ねると、印は 1 つ（${rows.onOther.join(" ")}）`);
    assert.match(rows.onOther[0], new RegExp(`^row:${rows.other}:(before|after)$`), "印は、重ねた行の線だけ（グループの枠は残らない）");
    assert.deepEqual(rows.left, [], "やめたら印は残らない");
    assert.deepEqual(foreign.onPage, [`page:${fixture.projects.alpha}`], "ほかのプロジェクトのチャットをページに重ねると、ページの枠");
    assert.equal(foreign.onGroup.length, 1, `グループに重ねると、印は 1 つ（${foreign.onGroup.join(" ")}）`);
    assert.match(foreign.onGroup[0], /^group:/, "印はグループの枠だけ（ページの枠は残らない）");
    assert.deepEqual(foreign.left, [], "やめたら印は残らない");
    assert.deepEqual(board.onColumn, [`column:${board.column}`, "lane"], "レーンの中の列の上では、列とレーンの両方");
    assert.deepEqual(board.onHead, ["lane"], "レーンの見出しでは、レーンだけ（列の枠は残らない）");
    assert.deepEqual(board.back, [`column:${board.column}`, "lane"], "列へ戻ると、また両方");
    assert.deepEqual(board.left, [], "やめたら印は残らない");
  },
};
