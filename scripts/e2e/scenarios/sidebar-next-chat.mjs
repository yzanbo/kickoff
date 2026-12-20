// 次・前のチャットを開く操作（sidebar の chatSteps。既定のキーはない）は、サイドバーに並ぶ順（同じチャットの 2 つ目からの行は数えない）で、
// 開いているチャットの隣を開き、端では回り込む。形: 開いているチャットが一覧の上の要対応と一覧の 2 か所に出る（失敗のチャット）・最後の行から次（先頭へ）。
// 開いたチャットは既読になりうるので、終わりに初めの未読へ戻す（失敗のチャットは開いても失敗のまま要対応に残る）。
// 戻す前にチャットを開いていない画面へ移る（開いたままだと、未読に戻したチャットを画面がまた既読にする）
import assert from "node:assert/strict";
import { rendererModule } from "../../devtools/cdp.mjs";
import { inSidebar, openSidebar } from "../sidebarView.mjs";

/** 起点のチャットと、そこから step で開くはずのチャット（決まったデータの名前。「標準」の並び: 要対応 18・6・7・19・8 → 一覧 6・1・14・8・…・26） */
const STEPS = [
  { from: "failed", step: 1, to: "long" },
  { from: "failed", step: -1, to: "waitChild" },
  { from: "someArchivedParent", step: 1, to: "waitParent" },
];

const routeChat = `Number(location.hash.match(/\\/chats\\/(\\d+)/)?.[1] ?? 0)`;

export default {
  name: "sidebar-next-chat",
  title: "次・前のチャットを開く操作は、サイドバーに並ぶ順で隣を開く（2 か所に出るチャットは最初の行で数える）",
  async setup(ctx) {
    // 開くと既読になるかもしれないチャットの、初めの未読
    const ids = STEPS.flatMap((s) => [s.from, s.to]).map((k) => ctx.fixture.chats[k]);
    ctx.state.unread = [];
    for (const id of new Set(ids)) if ((await ctx.api("GET", `/api/chats/${id}`)).chat.unread) ctx.state.unread.push(id);
  },
  async act(ctx) {
    const { projects, chats } = ctx.fixture;
    ctx.state.results = [];
    for (const { from, step, to } of STEPS) {
      await openSidebar(ctx, {}, [], `#/projects/${projects.alpha}/chats/${chats[from]}`);
      const opened = await ctx.eval(
        inSidebar(`
        const count = rowsOf(${chats[from]}).length;
        (await import(${JSON.stringify(rendererModule("src/features/sidebar/ui/commands.ts"))})).chatSteps.run(${step});
        const t0 = performance.now();
        while (${routeChat} === ${chats[from]} && performance.now() - t0 < 5000) await frame();
        return { count, now: ${routeChat} };`),
      );
      ctx.state.results.push({ name: `${from} から ${step > 0 ? "次" : "前"}`, expected: chats[to], ...opened });
    }
  },
  async expect({ state: { results } }) {
    assert.equal(results[0].count, 2, "起点の失敗のチャットは、一覧の上の要対応と一覧の 2 か所に出る");
    for (const { name, expected, now } of results) assert.equal(now, expected, `${name}: サイドバーに並ぶ順の隣を開く`);
  },
  async cleanup(ctx) {
    await ctx.open(`#/projects/${ctx.fixture.projects.alpha}`);
    for (const id of ctx.state.unread ?? []) await ctx.api("POST", `/api/chats/${id}/unseen`);
  },
};
