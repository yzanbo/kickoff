// 右クリックの「新しいチャット」は、項目のバッジに出したグループ・作業場所で始まる（バッジと違う場所で始まると、別の作業場所のファイルを変えてしまう）。
// サイドバーの見出しと行・ボードの列の見出しから始めて、下書きの作成先を見る。パネルのタブからは、右クリックしたペインに開く
import assert from "node:assert/strict";
import { rendererModule } from "../../devtools/cdp.mjs";
import { splitRight, TAB_BARS, tabNamed } from "../chatPanelView.mjs";
import { inSidebar, MENU_HELPER, openSidebar, until } from "../sidebarView.mjs";

/** 右のペインで表示中にするチャットと、左のペインで右クリックするチャット */
const SHOWN = "長いチャット（120 回）";
const CLICKED = "固定したチャット";

/** 画面の中で body を流す。body の中の startFrom(el) は、el を右クリックして「新しいチャット」を押し、項目のバッジと、できた下書きの作成先を返す */
const inPage = (body) =>
  inSidebar(`${MENU_HELPER}
    const { placedDrafts } = await import(${JSON.stringify(rendererModule("src/features/chatPanel/ui/drafts/panelDrafts.ts"))});
    const startFrom = async (el) => {
      const before = new Set(placedDrafts().map((d) => d.key));
      const item = await menuItem(el, "新しいチャット");
      const badges = [...item.querySelectorAll(".menu-place-badge")].map((b) => b.textContent.trim());
      item.click();
      const added = () => placedDrafts().find((d) => !before.has(d.key));
      ${until("added()", "新しいチャットのタブが開く")}
      const { projectId, group = null, worktree = null } = added();
      return { badges, projectId, group, worktree };
    };
    ${body}`);

export default {
  name: "new-chat-place",
  title: "右クリックの「新しいチャット」は、バッジに出したグループ・作業場所で始まり、パネルのタブからなら右クリックしたペインに開く",
  async setup(ctx) {
    await openSidebar(ctx, { layout: "stack", grouping: "group" });
  },
  async act(ctx) {
    const { fixture, state } = ctx;
    const { alpha } = fixture.projects;
    const column = `document.querySelector('.board-main .board-column[data-group-id="${fixture.groups.fixes}"] .group-column-head')`;
    const head = `[...document.querySelectorAll('.workspaces .workspace-page[data-project-id="${alpha}"] .custom-group-head')].find((el) => el.querySelector(".custom-group-name")?.textContent.trim() === "調べもの")`;
    await ctx.waitFor(column, "ボードのグループの列が出る");
    state.column = await ctx.eval(inPage(`return startFrom(${column});`));
    state.head = await ctx.eval(inPage(`return startFrom(${head});`));
    state.row = await ctx.eval(inPage(`return startFrom(rowsOf(${fixture.chats.worktree2})[0]);`));

    // パネルを 2 つのペインに分ける（ピントは右のペインに移る）。左のペインのタブを右クリックする
    await ctx.eval(`(location.hash = "#/projects/${alpha}/chats/${fixture.chats.long}", 1)`);
    await ctx.waitFor(`${tabNamed(SHOWN)}?.getAttribute("aria-selected") === "true"`, "長いチャットのタブが表示中になる");
    await ctx.eval(splitRight(SHOWN));
    await ctx.waitFor(`${TAB_BARS}.length === 2`, "ペインが 2 つになる");
    state.panes = await ctx.eval(
      inPage(`
        const counts = () => ${TAB_BARS}.map((bar) => bar.querySelectorAll("[role=tab]").length);
        const before = counts();
        await startFrom(${tabNamed(CLICKED)});
        ${until("counts().join() !== before.join()", "タブが 1 つ増える")}
        return { before, after: counts() };`),
    );
  },
  async expect({ fixture, state }) {
    const { alpha: projectId } = fixture.projects;
    const { research, fixes } = fixture.groups;
    assert.deepEqual(state.column, { badges: ["直しもの", "本体"], projectId, group: fixes, worktree: null }, "ボードの列の見出し: そのグループの本体");
    assert.deepEqual(state.head, { badges: ["調べもの", "本体"], projectId, group: research, worktree: null }, "サイドバーの見出し: そのグループの本体");
    assert.deepEqual(state.row, { badges: ["調べもの", "WT"], projectId, group: research, worktree: fixture.worktrees.list }, "サイドバーの行: そのチャットのグループと作業場所");
    const { before, after } = state.panes;
    assert.deepEqual(after, [before[0] + 1, before[1]], "パネルのタブ: ピントのあるペインでなく、右クリックしたペインに開く");
  },
};
