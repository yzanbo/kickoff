// アーカイブ済みの子チャットの行を、グループの見出し・まとめないときの一覧の行の間へ落とすと、親から外すのと一緒にアーカイブから戻す確かめが出る。
// 形: 「子チャットのある親チャット」の子をアーカイブし、親の下の「アーカイブ済み」から運ぶ。親から外すと元の親の下へは戻せないので、どちらも確かめで
// やめて、変わらないことまで見る（外して戻したあとの形は dropActions.test.ts と routes.childHandoff.test.ts）。cleanup で子をアーカイブから戻す
import assert from "node:assert/strict";
import { ANSWER_HELPER, DROP_NAMES, inSidebarDrag, openSidebar, until } from "../sidebarView.mjs";

const GROUP = "直しもの";

export default {
  name: "sidebar-archived-child-drop",
  title: "アーカイブ済みの子チャットをグループ・行の間へ落とすと、親から外してアーカイブから戻す確かめが出る",
  async setup(ctx) {
    const { chats } = ctx.fixture;
    assert.equal((await ctx.api("GET", `/api/chats/${chats.child}`)).chat.parent_chat_id, chats.parent, "運ぶのは「子チャットのある親チャット」の子");
    await ctx.api("PATCH", `/api/chats/${chats.child}`, { archived: true });
  },
  async act(ctx) {
    const { chats } = ctx.fixture;
    /** 見え方 view で開き、アーカイブ済みの子を target（画面の中の式）の要素へ落として、出た印と確かめの文を読み、やめる */
    const dropOn = async (view, target, frac = 0.5) => {
      await openSidebar(ctx, { layout: "stack", showArchivedChats: true, ...view }, [`children:${chats.parent}`, `children:${chats.parent}/archived`]);
      return ctx.eval(
        inSidebarDrag(`${DROP_NAMES} ${ANSWER_HELPER}
          const target = ${target};
          const d = drag(rowsOf(${chats.child}).find((r) => r.closest(".workspace-page")));
          await d.over(target, ${frac});
          const marks = marked();
          await d.drop(target, ${frac});
          ${until(`document.querySelector("dialog[open] .app-dialog-title")`, "確かめが出る")}
          const text = document.querySelector("dialog[open]").textContent;
          await answer("キャンセル");
          return { marks, text };`),
      );
    };
    ctx.state.onGroup = await dropOn({ grouping: "group" }, `[...document.querySelectorAll(".workspaces .custom-group")].find((g) => groupName(g) === "${GROUP}").querySelector(".custom-group-head")`);
    ctx.state.between = await dropOn({ grouping: "none" }, `rowsOf(${chats.queued}).find((r) => r.closest(".workspace-page"))`, 0.25);
  },
  async expect(ctx) {
    const { chats, projects } = ctx.fixture;
    const { onGroup, between } = ctx.state;
    assert.deepEqual(onGroup.marks, [`p${projects.alpha}/group:${GROUP}`], "グループに印が付く");
    assert.ok(onGroup.text.includes(`アーカイブから戻し、親のないチャットにして、サイドバーの「${GROUP}」に並べます。`), onGroup.text);
    assert.equal(between.marks.length, 1, `重ねた行に線が出る（${between.marks.join()}）`);
    assert.match(between.marks[0], new RegExp(`^row:.*${chats.queued}:before$`), "線は重ねた行の前");
    assert.ok(between.text.includes("アーカイブから戻し、親のないチャットにして、サイドバーの一覧に並べます。"), between.text);
    const { chat } = await ctx.api("GET", `/api/chats/${chats.child}`);
    assert.deepEqual([chat.parent_chat_id, chat.group_id, Boolean(chat.archived_at)], [chats.parent, null, true], "やめたら何も変わらない");
  },
  async cleanup(ctx) {
    await ctx.api("PATCH", `/api/chats/${ctx.fixture.chats.child}`, { archived: false }).catch(() => {});
  },
};
