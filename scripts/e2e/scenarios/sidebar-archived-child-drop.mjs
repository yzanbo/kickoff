// アーカイブ済みの子チャットの行を、グループの見出し・まとめないときの一覧の行の間へ落とすと、親から外すのと一緒にアーカイブから戻す確かめが出る。
// 行の間へは、先に別にアーカイブした孫も一緒に選んで運べる（子を戻しても孫は戻らないので、孫も戻すと言う）。
// 形: 「子チャットのある親チャット」の孫、子の順にアーカイブし、親の下の「アーカイブ済み」から運ぶ。親から外すと元の親の下へは戻せないので、どれも確かめで
// やめて、変わらないことまで見る（外して戻したあとの形は detachChild.test.ts・dropActions.test.ts と routes.childHandoff.test.ts）。cleanup でどちらもアーカイブから戻す
import assert from "node:assert/strict";
import { ANSWER_HELPER, DROP_NAMES, inSidebarDrag, openSidebar, until } from "../sidebarView.mjs";

const GROUP = "直しもの";

export default {
  name: "sidebar-archived-child-drop",
  title: "アーカイブ済みの子チャットをグループ・行の間へ落とすと、親から外してアーカイブから戻す確かめが出る",
  async setup(ctx) {
    const { chats } = ctx.fixture;
    assert.equal((await ctx.api("GET", `/api/chats/${chats.child}`)).chat.parent_chat_id, chats.parent, "運ぶのは「子チャットのある親チャット」の子");
    for (const id of [chats.grandchild, chats.child]) await ctx.api("PATCH", `/api/chats/${id}`, { archived: true });
  },
  async act(ctx) {
    const { chats } = ctx.fixture;
    /** 見え方 view で開き、アーカイブ済みの子（picked があれば、それを選んで一緒に）を target（画面の中の式）の要素へ落として、出た印と確かめの文を読み、やめる */
    const dropOn = async (view, target, { frac = 0.5, picked = [] } = {}) => {
      const folds = [chats.parent, chats.child].flatMap((id) => [`children:${id}`, `children:${id}/archived`]);
      await openSidebar(ctx, { layout: "stack", showArchivedChats: true, ...view }, folds);
      return ctx.eval(
        inSidebarDrag(`${DROP_NAMES} ${ANSWER_HELPER}
          const target = ${target};
          const inPage = (id) => rowsOf(id).find((r) => r.closest(".workspace-page"));
          for (const id of ${JSON.stringify(picked)}) { click(inPage(id), { metaKey: true }); await frame(); }
          const d = drag(inPage(${chats.child}));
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
    const row = `rowsOf(${chats.queued}).find((r) => r.closest(".workspace-page"))`;
    ctx.state.between = await dropOn({ grouping: "none" }, row, { frac: 0.25 });
    ctx.state.both = await dropOn({ grouping: "none" }, row, { frac: 0.25, picked: [chats.child, chats.grandchild] });
  },
  async expect(ctx) {
    const { chats, projects } = ctx.fixture;
    const { onGroup, between, both } = ctx.state;
    assert.deepEqual(onGroup.marks, [`p${projects.alpha}/group:${GROUP}`], "グループに印が付く");
    assert.ok(onGroup.text.includes(`アーカイブから戻し、親のないチャットにして、サイドバーの「${GROUP}」に並べます。`), onGroup.text);
    assert.equal(between.marks.length, 1, `重ねた行に線が出る（${between.marks.join()}）`);
    assert.match(between.marks[0], new RegExp(`^row:.*${chats.queued}:before$`), "線は重ねた行の前");
    assert.ok(between.text.includes("アーカイブから戻し、親のないチャットにして、サイドバーの一覧に並べます。"), between.text);
    assert.ok(!between.text.includes("一緒に選んだ"), between.text);
    assert.deepEqual(both.marks, between.marks, "孫も一緒に選んで運んでも、同じ所に線が出る");
    assert.ok(both.text.includes("一緒に選んだアーカイブ済みの 1 件も、アーカイブから戻します。"), both.text);
    for (const [id, parent] of [[chats.child, chats.parent], [chats.grandchild, chats.child]]) {
      const { chat } = await ctx.api("GET", `/api/chats/${id}`);
      assert.deepEqual([chat.parent_chat_id, chat.group_id, Boolean(chat.archived_at)], [parent, null, true], "やめたら何も変わらない");
    }
  },
  async cleanup(ctx) {
    const { chats } = ctx.fixture;
    for (const id of [chats.child, chats.grandchild]) await ctx.api("PATCH", `/api/chats/${id}`, { archived: false }).catch(() => {});
  },
};
