// グループの見出しを運ぶと、運んだとおりに並ぶ。つかむ所は 3 つ（サイドバーの見出し・プロジェクトのボードのグループの列・パネルのまとまりのチップ）で、
// 保存はどれも saveGroupOrder（グループの並びはコア、「No Chat Group」の位置は画面の設定）。関数のテストだけでは、運んだものと相手の取り違えや、
// 出していないグループの渡し忘れに気づけない
import assert from "node:assert/strict";
import { rendererModule, STORAGE_IMPORTS } from "../../devtools/cdp.mjs";
import { CHAT_PANEL } from "../chatPanelView.mjs";
import { inSidebarDrag, openSidebar } from "../sidebarView.mjs";

/** alpha のグループ（決まったデータの 2 つと、この本が足す 1 つ）と「No Chat Group」の名前 */
const A = "調べもの";
const B = "直しもの";
const C = "足したグループ";
const NO = "No Chat Group";

/** 運ぶ順と、運んだあとの並び（sidebar = サイドバーの見出し・here = 運んだ所の並び・core = コアの並び）。始めは A・No・B・C */
const MOVES = [
  { place: "sidebar", from: A, to: C, sidebar: [NO, B, C, A], here: [NO, B, C, A], core: [B, C, A] },
  { place: "board", from: NO, to: C, sidebar: [B, C, NO, A], here: [B, C, NO, A], core: [B, C, A] },
  // C はチップの列から隠してある（見えているチップだけの並びを保存すると、C が後ろへ回る）。「No Chat Group」のチップはいつも最後で、つかめない
  { place: "chips", from: B, to: A, sidebar: [C, NO, A, B], here: [A, B], core: [C, A, B] },
];

/**
 * 画面の中で使う、見出しの出る所の補助の文。places の box は落とす先の要素・head はつかむ所・name は名前。headsOf(place) はつかめる見出し（名前と要素）、
 * namesOf(place) はその名前の並び（「固定」のようなつかめない見出しは入らない）
 */
const placesOf = (projectId) => `
  const places = {
    sidebar: { box: '.workspaces .workspace-page[data-project-id="${projectId}"] .custom-group', head: ":scope > .custom-group-head", name: ".custom-group-name" },
    board: { box: ".board-main .board-column", head: ".group-column-head", name: ".tone-chip-label" },
    chips: { box: "${CHAT_PANEL} .panel-tab-group", head: ".panel-tab-cluster", name: ".panel-tab-cluster-text" },
  };
  const headsOf = ({ box, head, name }) =>
    [...document.querySelectorAll(box)]
      .map((el) => ({ el, head: el.querySelector(head) }))
      .filter((h) => h.head?.draggable)
      .map((h) => ({ ...h, name: h.head.querySelector(name).textContent.trim() }));
  const namesOf = (place) => headsOf(place).map((h) => h.name);`;

/** 見出し from をつかんで to へ落とし、サイドバーが want の並びになる（か 5 秒たつ）まで待って、並びを返す。つかんだ印は次の回に立つので、同じ所に 2 回重ねてから落とす */
const carry = (projectId, { place, from, to, sidebar }) =>
  inSidebarDrag(`${placesOf(projectId)}
    const find = (name) => headsOf(places.${place}).find((h) => h.name === name);
    const moving = drag(find(${JSON.stringify(from)}).head);
    const target = find(${JSON.stringify(to)}).el;
    await moving.over(target);
    await moving.over(target);
    await moving.drop(target);
    for (let i = 0; i < 100 && namesOf(places.sidebar).join() !== ${JSON.stringify(sidebar.join())}; i++) await frame();
    return { sidebar: namesOf(places.sidebar), here: namesOf(places.${place}) };`);

/** place の見出しが names の並びになるまで待つ */
const waitNames = (ctx, place, names) =>
  ctx.waitFor(`(() => { ${placesOf(ctx.fixture.projects.alpha)} return namesOf(places.${place}).join() === ${JSON.stringify(names.join())}; })()`, `${place} の見出しが ${names.join("・")} の並びになる`);

/** コアのグループ（並びの順） */
const coreGroups = async (ctx) => (await ctx.api("GET", `/api/projects/${ctx.fixture.projects.alpha}/groups`)).sort((a, b) => a.position - b.position);

export default {
  name: "group-reorder",
  title: "グループの見出しを運ぶと、サイドバー・ボードの列・パネルのチップのどこからでも、運んだとおりに並ぶ（出していないグループの順も、「No Chat Group」の位置も）",
  async setup(ctx) {
    const { projects, groups } = ctx.fixture;
    ctx.state.added = (await ctx.api("POST", `/api/projects/${projects.alpha}/groups`, { name: C })).id;
    await openSidebar(ctx, { layout: "stack", grouping: "group" });
    await ctx.eval(`(async () => { ${STORAGE_IMPORTS} s.writeSetting(k.groups.ungroupedAt(${projects.alpha}), [${groups.research}]); return 1; })()`);
    for (const place of ["sidebar", "board"]) await waitNames(ctx, place, [A, NO, B, C]);
  },
  async act(ctx) {
    const { fixture, state } = ctx;
    const { alpha } = fixture.projects;
    state.moved = [];
    for (const move of MOVES) {
      if (move.place === "chips") {
        await ctx.eval(`(async () => { ${STORAGE_IMPORTS}
          const { settings } = (await import(${JSON.stringify(rendererModule("src/features/chatPanel/ui/storage.ts"))})).storage;
          s.writeSetting(settings.tabGrouping("kanban"), "group");
          s.writeSetting(settings.hiddenGroups, ["${state.added}"]);
          location.hash = "#/projects/${alpha}/chats/${fixture.chats.long}";
          return 1; })()`);
        await waitNames(ctx, "chips", [B, A]);
      }
      const shown = await ctx.eval(carry(alpha, move));
      state.moved.push({ ...shown, core: (await coreGroups(ctx)).map((g) => g.name) });
    }
  },
  async expect({ state }) {
    MOVES.forEach(({ place, from, to, sidebar, here, core }, i) => {
      const label = `${place} で「${from}」を「${to}」へ落とす`;
      assert.deepEqual(state.moved[i].core, core, `${label}: コアの並び`);
      assert.deepEqual(state.moved[i].sidebar, sidebar, `${label}: サイドバーの見出しの並び`);
      assert.deepEqual(state.moved[i].here, here, `${label}: 落とした所の並び`);
    });
  },
  async cleanup(ctx) {
    const { projects, groups } = ctx.fixture;
    try {
      if (ctx.state.added) await ctx.api("DELETE", `/api/groups/${ctx.state.added}`);
    } finally {
      // 足したグループを消せなくても、並びは戻す（残すと、あとに流す筋書きまで落ちる）
      await ctx.api("PUT", `/api/projects/${projects.alpha}/groups/order`, { ids: [groups.research, groups.fixes] });
    }
  },
};
