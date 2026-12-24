// サイドバーで、同じページ・同じ受け方の落とし先が 2 つあるとき、印は重ねた方にだけ出て、落とした結果も重ねた方のものになり、サイドバーの外へ出ると印は消える。
// 形: 同じページの 2 つのグループ・No Chat Group の中の「アーカイブ済み」といちばん下の「アーカイブ済みへ」（前者はグループも移す）・
// 見出しの下の一覧（戻す所）といちばん下の「アーカイブ済み」・縦並びの 2 つのページの No Chat Group・スライドの 2 つの丸・丸と表に出ているページ
import assert from "node:assert/strict";
import { ANSWER_HELPER, DROP_NAMES, chatUntil, inSidebarDrag, openSidebar } from "../sidebarView.mjs";

/** 画面の中で流す式（ドラッグ・印の名前・確かめに答える補助のあとに body。page(id) はそのプロジェクトのページ、group(page, 名前) はその中のグループ） */
const inDrop = (body) =>
  inSidebarDrag(`${DROP_NAMES} ${ANSWER_HELPER}
    const page = (id) => document.querySelector('.workspaces .workspace-page[data-project-id="' + id + '"]');
    const group = (p, name) => [...p.querySelectorAll(".custom-group")].find((g) => groupName(g) === name);
    const pageRow = (id) => rowsOf(id).find((r) => r.closest(".workspace-page"));
    ${body}`);

export default {
  name: "sidebar-drop-one-of-two",
  title: "サイドバーの 2 つの落とし先の片方に重ねると、印も落とした結果も重ねた方のものになる",
  async setup(ctx) {
    const { chats, groups, projects } = ctx.fixture;
    assert.equal((await ctx.api("GET", `/api/chats/${chats.queued}`)).chat.group_id, null, "運ぶ「送信待ちのあるチャット」は、はじめは No Chat Group");
    assert.equal((await ctx.api("GET", `/api/chats/${chats.unread2}`)).chat.group_id, groups.fixes, "運ぶ「もう 1 つの未読」は、はじめは「直しもの」");
    // 縦並びの 2 つのページの No Chat Group のため、beta にもグループを作る（cleanup で消す）
    ctx.state.betaGroup = (await ctx.api("POST", `/api/projects/${projects.beta}/groups`, { name: "仮のグループ" })).id;
  },
  async act(ctx) {
    const { chats, groups, projects } = ctx.fixture;
    const { alpha, beta } = projects;
    const s = ctx.state;
    // 同じページの 2 つのグループ → サイドバーの外 → 「直しもの」へ落とす
    await openSidebar(ctx, { layout: "stack", grouping: "group" });
    s.groups = await ctx.eval(
      inDrop(`
        const d = drag(pageRow(${chats.queued}));
        await d.over(group(page(${alpha}), "調べもの"));
        const onResearch = marked();
        await d.over(group(page(${alpha}), "直しもの"));
        const onFixes = marked();
        await d.over(document.querySelector(".main-column"));
        const outside = marked();
        await d.over(group(page(${alpha}), "直しもの"));
        await d.drop(group(page(${alpha}), "直しもの"));
        return { onResearch, onFixes, outside };`),
    );
    s.groupsMoved = (await chatUntil(ctx, chats.queued, (c) => c.group_id === groups.fixes, "「直しもの」へ移る")).group_id;
    await ctx.api("PATCH", `/api/chats/${chats.queued}`, { group_id: null });
    // No Chat Group の中の「アーカイブ済み」と、いちばん下の「アーカイブ済みへ」（どちらもキーのない落とし先）。中へ落とすと、No Chat Group へ移してアーカイブする
    // （中の方とその見出しは、つかんだ行が重なり始めてから出る。ブラウザも、つかんだ行の上から重ね始める）
    const nestedThenGhost = `
      const d = drag(pageRow(${chats.unread2}));
      await d.over(pageRow(${chats.unread2}));
      const nested = group(page(${alpha}), "No Chat Group").querySelector(".nested-archive");
      const ghost = page(${alpha}).querySelector(".archive-drop.ghost");`;
    s.nested = await ctx.eval(
      inDrop(`${nestedThenGhost}
        await d.over(nested);
        const onNested = marked();
        await d.over(ghost);
        const onGhost = marked();
        await d.over(nested);
        const back = marked();
        await d.drop(nested);
        const asked = await answer("アーカイブ");
        return { onNested, onGhost, back, asked };`),
    );
    s.nestedResult = await chatUntil(ctx, chats.unread2, (c) => c.archived_at !== null, "アーカイブされる");
    await ctx.api("PATCH", `/api/chats/${chats.unread2}`, { archived: false, group_id: groups.fixes });
    await ctx.waitFor(`[...document.querySelectorAll('.workspaces a.chat-row[data-chat-id="${chats.unread2}"]')].some((r) => !r.closest(".archived-rows"))`, "戻したチャットが一覧に戻る");
    // いちばん下の「アーカイブ済みへ」へ落とすと、グループは変えずにアーカイブする
    s.ghost = await ctx.eval(
      inDrop(`${nestedThenGhost}
        await d.over(ghost);
        const onGhost = marked();
        await d.drop(ghost);
        const asked = await answer("アーカイブ");
        return { onGhost, asked };`),
    );
    s.ghostResult = await chatUntil(ctx, chats.unread2, (c) => c.archived_at !== null, "アーカイブされる");
    await ctx.api("PATCH", `/api/chats/${chats.unread2}`, { archived: false });
    // まとめないとき: 見出しの下の一覧（戻す所）と、いちばん下の「アーカイブ済み」
    await openSidebar(ctx, { layout: "stack", grouping: "none" }, [`p${alpha}/archived`]);
    s.restore = await ctx.eval(
      inDrop(`
        const main = page(${alpha}).querySelector(".restore-drop");
        const bottom = page(${alpha}).querySelector(".archive-drop:not(.nested-archive):not(.ghost)");
        // アーカイブしたチャット: 戻す所は受け、いちばん下のアーカイブ済みは（もうアーカイブ済みなので）受けない
        let d = drag(pageRow(${chats.archived}));
        await d.over(main);
        const archivedOnMain = marked();
        await d.over(bottom);
        const archivedOnBottom = marked();
        await d.over(main);
        await d.drop(main);
        const restoreAsked = await answer("キャンセル");
        // アーカイブしていないチャット: いちばん下のアーカイブ済みは受け、戻す所は受けない
        d = drag(pageRow(${chats.queued}));
        await d.over(bottom);
        const liveOnBottom = marked();
        await d.over(main);
        const liveOnMain = marked();
        await d.over(bottom);
        await d.drop(bottom);
        const archiveAsked = await answer("キャンセル");
        return { archivedOnMain, archivedOnBottom, restoreAsked, liveOnBottom, liveOnMain, archiveAsked };`),
    );
    // 縦並びの 2 つのページの No Chat Group
    await openSidebar(ctx, { layout: "stack", grouping: "group" });
    await ctx.waitFor(`document.querySelectorAll('.workspaces .workspace-page[data-project-id="${beta}"] .custom-group').length === 2`, "beta にも No Chat Group が出る");
    s.pages = await ctx.eval(
      inDrop(`
        const d = drag(pageRow(${chats.unread2}));
        await d.over(group(page(${beta}), "No Chat Group"));
        const onBeta = marked();
        await d.over(group(page(${alpha}), "No Chat Group"));
        const onAlpha = marked();
        await d.over(group(page(${beta}), "No Chat Group"));
        await d.drop(group(page(${beta}), "No Chat Group"));
        const asked = await answer("キャンセル");
        return { onBeta, onAlpha, asked };`),
    );
    s.pagesGroup = (await ctx.api("GET", `/api/chats/${chats.unread2}`)).chat.group_id;
    // スライド: 2 つの丸・丸と表に出ているページ（表は alpha。beta のチャットは隠れたページの行から運ぶ）
    await openSidebar(ctx, { layout: "slide", grouping: "group" });
    s.dots = await ctx.eval(
      inDrop(`
        const dot = (name) => [...document.querySelectorAll(".workspace-dots .workspace-dot")].find((b) => b.title.split("（")[0] === name);
        const common = document.querySelector(".workspace-dots .workspace-dot.common");
        let d = drag(pageRow(${chats.unread2}));
        await d.over(dot("beta"));
        const onBeta = marked();
        await d.over(common);
        const onCommon = marked();
        await d.over(dot("beta"));
        await d.drop(dot("beta"));
        const asked = await answer("キャンセル");
        d = drag(page(${beta}).querySelector('a.chat-row[data-chat-id="${chats.cancelled}"]'));
        await d.over(page(${alpha}));
        const onPage = marked();
        await d.over(dot("alpha"));
        const onDot = marked();
        await d.over(page(${alpha}));
        const back = marked();
        await d.end();
        return { onBeta, onCommon, commonName: dropName(common), asked, onPage, onDot, back, left: marked() };`),
    );
  },
  async expect({ fixture: { groups, projects }, state: s }) {
    const { alpha, beta } = projects;
    assert.deepEqual(s.groups.onResearch, [`p${alpha}/group:調べもの`], "グループに重ねると、そのグループだけ");
    assert.deepEqual(s.groups.onFixes, [`p${alpha}/group:直しもの`], "ほかのグループへ移ると、前のグループの印は残らない");
    assert.deepEqual(s.groups.outside, [], "サイドバーの外へ出ると、印は消える");
    assert.equal(s.groupsMoved, groups.fixes, "落とすと、重ねた「直しもの」へ移る");
    assert.deepEqual(s.nested.onNested, [`p${alpha}/archive-in:No Chat Group`], "No Chat Group の中のアーカイブ済みだけ");
    assert.deepEqual(s.nested.onGhost, [`p${alpha}/archive-ghost`], "いちばん下のアーカイブ済みへだけ");
    assert.deepEqual(s.nested.back, [`p${alpha}/archive-in:No Chat Group`], "中のアーカイブ済みへ戻ると、また中だけ");
    assert.match(s.nested.asked, /をアーカイブしますか？$/, "中のアーカイブ済みへ落とすと、アーカイブの確かめ");
    assert.equal(s.nestedResult.group_id, null, "中のアーカイブ済みへ落とすと、No Chat Group へも移る");
    assert.deepEqual(s.ghost.onGhost, [`p${alpha}/archive-ghost`], "いちばん下のアーカイブ済みへだけ");
    assert.match(s.ghost.asked, /をアーカイブしますか？$/, "いちばん下へ落としても、アーカイブの確かめ");
    assert.equal(s.ghostResult.group_id, groups.fixes, "いちばん下へ落とすと、グループは変わらない");
    assert.deepEqual(s.restore.archivedOnMain, [`p${alpha}/restore`], "アーカイブしたチャットは、戻す所だけ");
    assert.deepEqual(s.restore.archivedOnBottom, [], "アーカイブ済みは受けず、戻す所の印も残らない");
    assert.match(s.restore.restoreAsked, /をアーカイブから戻しますか？$/, "戻す所へ落とすと、戻す確かめ");
    assert.deepEqual(s.restore.liveOnBottom, [`p${alpha}/archive`], "アーカイブしていないチャットは、アーカイブ済みだけ");
    assert.deepEqual(s.restore.liveOnMain, [], "戻す所は受けず、アーカイブ済みの印も残らない");
    assert.match(s.restore.archiveAsked, /をアーカイブしますか？$/, "アーカイブ済みへ落とすと、アーカイブの確かめ");
    assert.deepEqual(s.pages.onBeta, [`p${beta}/group:No Chat Group`], "beta の No Chat Group だけ");
    assert.deepEqual(s.pages.onAlpha, [`p${alpha}/group:No Chat Group`], "alpha の No Chat Group だけ（beta の印は残らない）");
    assert.match(s.pages.asked, /を「beta」へ移しますか？$/, "beta の No Chat Group へ落とすと、beta へ移す確かめ");
    assert.equal(s.pagesGroup, groups.fixes, "やめたので、グループは変わらない");
    assert.deepEqual(s.dots.onBeta, ["dot:beta"], "beta の丸だけ");
    assert.deepEqual(s.dots.onCommon, [s.dots.commonName], "共通の丸だけ（beta の丸の印は残らない）");
    assert.match(s.dots.asked, /を「beta」へ移しますか？$/, "beta の丸へ落とすと、beta へ移す確かめ");
    assert.deepEqual(s.dots.onPage, [`page:${alpha}`], "表に出ているページだけ");
    assert.deepEqual(s.dots.onDot, ["dot:alpha"], "同じプロジェクトの丸だけ（ページの印は残らない）");
    assert.deepEqual(s.dots.back, [`page:${alpha}`], "ページへ戻ると、ページだけ");
    assert.deepEqual(s.dots.left, [], "やめたら印は残らない");
  },
  async cleanup(ctx) {
    const { chats, groups } = ctx.fixture;
    await ctx.api("PATCH", `/api/chats/${chats.queued}`, { group_id: null }).catch(() => {});
    await ctx.api("PATCH", `/api/chats/${chats.unread2}`, { archived: false }).catch(() => {});
    await ctx.api("PATCH", `/api/chats/${chats.unread2}`, { group_id: groups.fixes }).catch(() => {});
    if (ctx.state.betaGroup) await ctx.api("DELETE", `/api/groups/${ctx.state.betaGroup}`).catch(() => {});
  },
};
