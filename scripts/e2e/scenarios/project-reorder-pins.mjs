// プロジェクトの並べ替えを、サイドバー（縦並びのカード）と全プロジェクトのボード（レーン）の両方で見る。
// 1. 実際に落とす: サイドバーで alpha を beta の後ろへ落とすと、コアの並びが変わり、並び順が「手動」になる。ボードで元へ戻す
//    （保存の関数だけのテストでは、落とした所からのつなぎ忘れに気づけない）
// 2. 固定の境をまたいで運んでも並びが変わらないとき（alpha だけを固定して、beta と互いの所へ運ぶ。固定の境では自分の側の端に寄せるので、いまの位置に戻る）は、
//    並べ替えの線が出ない。固定がなければ線が出ることを先に見る（つかみ方・重ね方が合っていないだけで線が出ないのを、通ったことにしない）
import assert from "node:assert/strict";
import { STORAGE_IMPORTS } from "../../devtools/cdp.mjs";
import { DROP_NAMES, inSidebarDrag, openSidebar, until } from "../sidebarView.mjs";

/**
 * 画面の中で使う、並べ替える物の補助の文。places はサイドバーのカードとボードのレーン（どちらも見出しをつかむ）、namesOf(place) は alpha と beta の並び。
 * carry(place, from, to, side) は from をつかんで to の前か後ろへ運び、出た線（data-drop。なければ null）と、落とす drop・やめる end を返す。
 * 前後は見出しの行（data-drop-row）の上半分か下半分で決まる。つかんだ印は次の回に立つ（dragGhost.ts の after）ので、同じ所に 2 回重ねてから線を読む
 */
const placesOf = ({ alpha, beta }) => `${DROP_NAMES}
  const NAMES = { ${alpha}: "alpha", ${beta}: "beta" };
  const places = {
    sidebar: {
      items: () => [...document.querySelectorAll(".workspaces .workspace-page[data-project-id]")].map((page) => ({ name: NAMES[page.dataset.projectId], el: page.closest(".stack-item") })),
      head: ".workspace-head",
    },
    board: {
      items: () => [...document.querySelectorAll(".board-main .board-lane")].map((lane) => ({ name: laneName(lane), el: lane })),
      head: ".board-lane-head",
    },
  };
  const namesOf = (place) => place.items().map((i) => i.name).filter((name) => Object.values(NAMES).includes(name));
  const carry = async (place, from, to, side) => {
    const find = (name) => place.items().find((i) => i.name === name).el;
    const target = find(to);
    const row = target.querySelector("[data-drop-row]");
    const frac = side === "after" ? 0.75 : 0.25;
    const moving = drag(find(from).querySelector(place.head));
    await moving.over(row, frac);
    await moving.over(row, frac);
    return { line: target.dataset.drop ?? null, drop: () => moving.drop(row, frac), end: () => moving.end() };
  };`;

/** alpha と beta を互いの所へ運んだときの線を、サイドバーとボードで読む（落とさない） */
const readLines = (projects) =>
  inSidebarDrag(`${placesOf(projects)}
    const lineOn = async (place, from, to, side) => {
      const moving = await carry(place, from, to, side);
      await moving.end();
      return moving.line;
    };
    const both = async (place) => ({ down: await lineOn(place, "alpha", "beta", "after"), up: await lineOn(place, "beta", "alpha", "before") });
    return { sidebar: await both(places.sidebar), board: await both(places.board) };`);

/** place（sidebar か board）で alpha を beta の前か後ろへ落とし、サイドバーもボードもその並びになって、並び順が「手動」になるまで待つ。落とす前の並び順を返す */
const dropAlpha = (projects, place, side) =>
  inSidebarDrag(`${STORAGE_IMPORTS} ${placesOf(projects)}
    const listOrder = () => s.readSetting(k.projects.listOrder);
    const before = listOrder();
    await (await carry(places.${place}, "alpha", "beta", "${side}")).drop();
    ${until(
      `Object.values(places).every((p) => namesOf(p).join() === "${side === "after" ? "beta,alpha" : "alpha,beta"}") && listOrder() === "manual"`,
      `${place} で落とした並びになり、並び順が手動になる`,
    )}
    return before;`);

/** コアの並び（利用者のプロジェクトの ID を、並び順の position の順に） */
const coreOrder = async (ctx) =>
  (await ctx.api("GET", "/api/projects"))
    .filter((p) => p.kind === null)
    .sort((a, b) => a.position - b.position)
    .map((p) => p.id);

export default {
  name: "project-reorder-pins",
  title: "プロジェクトを落とすと並びが変わって「手動」になり、固定の境をまたいでも並びが変わらないときは線が出ない（サイドバーもボードも）",
  async setup(ctx) {
    const { projects } = ctx.fixture;
    const list = await ctx.api("GET", "/api/projects");
    assert.deepEqual(
      list.filter((p) => p.pinned).map((p) => p.name),
      [],
      "はじめは、固定したプロジェクトがない",
    );
    ctx.state.order = await coreOrder(ctx);
    await openSidebar(ctx, { layout: "stack", projectOrder: "recent" }, [], "#/projects");
    await ctx.waitFor(
      `document.querySelectorAll(".board-main .board-lane").length >= 2 && document.querySelector('.workspaces .workspace-page[data-project-id="${projects.beta}"]')`,
      "ボードのレーンと、サイドバーのカードが出る",
    );
  },
  async act(ctx) {
    const { state } = ctx;
    const { projects } = ctx.fixture;
    state.free = await ctx.eval(readLines(projects));

    state.listOrder = await ctx.eval(dropAlpha(projects, "sidebar", "after"));
    state.bySidebar = await coreOrder(ctx);
    await ctx.eval(dropAlpha(projects, "board", "before"));
    state.byBoard = await coreOrder(ctx);

    await ctx.api("PATCH", `/api/projects/${projects.alpha}`, { pinned: true });
    await ctx.waitFor(`document.querySelector(".workspaces .project-section-label.pinned")`, "alpha が固定の見出しの下に出る");
    state.pinned = await ctx.eval(readLines(projects));
  },
  async expect({ fixture, state }) {
    const { alpha, beta } = fixture.projects;
    const lines = { down: "after", up: "before" };
    assert.deepEqual(state.free, { sidebar: lines, board: lines }, "固定がなければ、サイドバーにもボードにも線が出る");

    const others = state.order.filter((id) => id !== alpha && id !== beta);
    assert.equal(state.listOrder, "recent", "落とす前は「最近動いた順」");
    assert.deepEqual(state.bySidebar, [beta, alpha, ...others], "サイドバーで alpha を beta の後ろへ落とすと、コアの並びが変わる");
    assert.deepEqual(state.byBoard, [alpha, beta, ...others], "ボードで alpha を beta の前へ落とすと、コアの並びが変わる");

    const none = { down: null, up: null };
    assert.deepEqual(state.pinned, { sidebar: none, board: none }, "alpha だけを固定すると、beta との境には、サイドバーにもボードにも線が出ない");
  },
  async cleanup(ctx) {
    await ctx.api("PATCH", `/api/projects/${ctx.fixture.projects.alpha}`, { pinned: false }).catch(() => {});
    if (ctx.state.order) await ctx.api("PUT", "/api/projects/order", { ids: ctx.state.order });
  },
};
