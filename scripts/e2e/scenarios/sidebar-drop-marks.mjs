// サイドバーへチャットを運んでいる間の落とし先の印は、落ちる所を正しく見せる。
// 形: 2 つのプロジェクトのチャットを選んで見出しの下の一覧（アーカイブ済みを戻す所）へ重ねると、落とせない印（drop-blocked）になり、落とせる印（drop-target）にならない。
// アーカイブしたプロジェクト（チャットを移せない先）へほかのプロジェクトのチャットを重ねると、落とせない印（chat-drop-blocked）とカーソルの横の理由になる。
// 固定したものとしていないものをまとめて運び、行の間へ重ねると、印は出ずに、並べ替えられない理由になる（固定したものは先頭に集まるので、一緒には入れられない）
import assert from "node:assert/strict";
import { inSidebarDrag, openSidebar } from "../sidebarView.mjs";

/** カーソルの横に出ている、落とせない理由 */
const HINT = `(document.querySelector(".drop-blocked-hint")?.textContent.trim() ?? null)`;

export default {
  name: "sidebar-drop-marks",
  title: "サイドバーの落とし先の印は、落とせるか・どこに落ちるかのとおりに出る",
  async setup() {},
  async act(ctx) {
    const { alpha, gamma } = ctx.fixture.projects;
    const { archived, cancelled, parent, pinned, queued, unread } = ctx.fixture.chats;
    // まとめない縦並びで、alpha のアーカイブ済みを開く（アーカイブしたチャットの行を運ぶため）
    await openSidebar(ctx, { layout: "stack", grouping: "none" }, [`p${alpha}/archived`]);
    ctx.state.restore = await ctx.eval(
      inSidebarDrag(`
        const from = rowsOf(${archived})[0];
        // ⌘ で alpha のアーカイブしたチャットと beta のチャットを選び、選んだものをまとめて運ぶ
        click(from, { metaKey: true });
        await frame();
        click(rowsOf(${cancelled})[0], { metaKey: true });
        await frame();
        const picked = selected();
        const target = from.closest(".workspace-page").querySelector(".restore-drop");
        const d = drag(from);
        const accepted = await d.over(target);
        const cls = [...target.classList];
        await d.end();
        key(from, "Escape");
        return { picked, accepted, cls };`),
    );
    // しまったプロジェクトも出す縦並びで、alpha のチャットを gamma（アーカイブしたプロジェクト）へ運ぶ
    await openSidebar(ctx, { layout: "stack", grouping: "none", showArchivedProjects: true }, []);
    ctx.state.closed = await ctx.eval(
      inSidebarDrag(`
        const from = rowsOf(${unread})[0];
        const target = document.querySelector('.workspaces .workspace-page[data-project-id="${gamma}"]');
        const d = drag(from);
        const accepted = await d.over(target);
        const cls = [...target.classList];
        const hint = ${HINT};
        await d.end();
        return { accepted, cls, hint };`),
    );
    // まとめない・グループ別のどちらでも、固定したものとしていないものを選んで、固定していない行の上の端へ
    ctx.state.mixed = [];
    for (const grouping of ["none", "group"]) {
      await openSidebar(ctx, { layout: "stack", grouping });
      const over = await ctx.eval(
        inSidebarDrag(`
          const page = (id) => rowsOf(id).find((r) => r.closest(".workspace-page"));
          for (const id of [${pinned}, ${parent}]) { click(page(id), { metaKey: true }); await frame(); }
          const d = drag(page(${parent}));
          await d.over(page(${queued}), 0.2);
          const seen = { marks: dropMarks().length, hint: ${HINT} };
          await d.end();
          return seen;`),
      );
      ctx.state.mixed.push({ grouping, ...over });
    }
  },
  async expect({ fixture, state: { restore, closed, mixed } }) {
    assert.deepEqual(restore.picked, [fixture.chats.cancelled, fixture.chats.archived].sort((a, b) => a - b), "2 つのプロジェクトのチャットを選ぶ");
    assert.equal(restore.accepted, false, "違うプロジェクトのチャットが混ざると落とせない");
    assert.ok(restore.cls.includes("drop-blocked"), `落とせない印が出る（${restore.cls.join(" ")}）`);
    assert.ok(!restore.cls.includes("drop-target"), `落とせる印は出ない（${restore.cls.join(" ")}）`);
    assert.equal(closed.accepted, false, "アーカイブしたプロジェクトへは落とせない");
    assert.ok(closed.cls.includes("chat-drop-blocked") && !closed.cls.includes("chat-drop-over"), `落とせない印が出る（${closed.cls.join(" ")}）`);
    assert.match(closed.hint ?? "", /^アーカイブしたプロジェクト「.+」へは、チャットを移せません$/, "カーソルの横に移せない理由が出る");
    for (const { grouping, marks, hint } of mixed) {
      assert.equal(marks, 0, `固定したものが混ざると、行の間の印は出ない（まとめ方 ${grouping}）`);
      assert.match(hint ?? "", /固定したチャットと固定していないチャットが混ざっている/, `カーソルの横に、まとめて並べ替えられない理由が出る（まとめ方 ${grouping}）`);
    }
  },
};
