// 同じチャットがサイドバーの置き場の違う 2 か所に出るとき、名前の変更の入力欄と「…」のメニューの印は、押した行にだけ出る。
// 形: 一覧の上の要対応と一覧（未読のチャット）・要対応「プロジェクト内」と一覧（要対応の親チャット）。それぞれ 2 か所の両方で見る
// （同じ置き場で孫が 2 か所に出る形は不具合の候補 5 なので、ここでは見ない）
import assert from "node:assert/strict";
import { inSidebar, openSidebar } from "../sidebarView.mjs";

const FORMS = [
  { name: "一覧の上の要対応と一覧", view: {}, chat: "unread" },
  { name: "要対応「プロジェクト内」と一覧", view: { waitingScope: "project" }, chat: "waitParent" },
];

/** 行の要素（li）の並び（横スライドの裏を除く）。印の出た行が、押した行と同じ位置かを見る */
const LIS = `const lis = () => [...document.querySelectorAll(".workspaces li.chat-row-item")].filter((li) => !li.closest("[inert]"));`;

/** nth 番目の行で名前を変え始め（Enter）、入力欄の出た行を見てから Esc でやめる */
const renameAt = (id, nth) => `${LIS}
  const target = rowsOf(${id})[${nth}];
  const at = lis().indexOf(target.closest("li"));
  target.focus();
  key(target, "Enter");
  await until(() => document.querySelector(".workspaces .chat-row.renaming input"), "名前の入力欄が出る");
  const shown = [...document.querySelectorAll(".workspaces .chat-row.renaming")].map((el) => lis().indexOf(el.closest("li")));
  key(document.querySelector(".workspaces .chat-row.renaming input"), "Escape");
  await until(() => !document.querySelector(".workspaces .chat-row.renaming"), "名前の入力欄が閉じる");
  return { at, shown };`;

/** nth 番目の行の「…」を押し、印の出た行を見てから閉じる */
const menuAt = (id, nth) => `${LIS}
  const target = rowsOf(${id})[${nth}];
  const at = lis().indexOf(target.closest("li"));
  click(target.closest("li").querySelector(".chat-row-more"));
  await until(() => document.querySelector(".workspaces .chat-row-actions.open"), "メニューの印が出る");
  const shown = [...document.querySelectorAll(".workspaces .chat-row-actions.open")].map((el) => lis().indexOf(el.closest("li")));
  click(document.querySelector(".workspaces .chat-row-actions.open .chat-row-more"));
  await until(() => !document.querySelector(".workspaces .chat-row-actions.open"), "メニューの印が消える");
  return { at, shown };`;

/** 画面の中の until（関数で条件を渡す。5 秒で投げる） */
const UNTIL = `const until = async (cond, label) => { const t0 = performance.now(); while (!cond()) { if (performance.now() - t0 > 5000) throw new Error(label + " にならない"); await frame(); } };`;

export default {
  name: "sidebar-twice-marks",
  title: "同じチャットが 2 か所に出るとき、名前の変更とメニューの印は押した行にだけ出る",
  async setup() {},
  async act(ctx) {
    ctx.state.results = [];
    for (const form of FORMS) {
      const id = ctx.fixture.chats[form.chat];
      await openSidebar(ctx, form.view);
      const count = await ctx.eval(inSidebar(`return rowsOf(${id}).length;`));
      // 2 か所に出ないとき（決まったデータの未読が前の確かめで変わったなど）は、押す行がないので先に落とす
      assert.equal(count, 2, `${form.name}: チャットが 2 か所に出る（決まったデータの未読が残っているか）`);
      for (const nth of [0, 1]) {
        const rename = await ctx.eval(inSidebar(`${UNTIL} ${renameAt(id, nth)}`));
        const menu = await ctx.eval(inSidebar(`${UNTIL} ${menuAt(id, nth)}`));
        ctx.state.results.push({ form: `${form.name}（${nth + 1} か所目）`, count, rename, menu });
      }
    }
  },
  async expect({ state: { results } }) {
    for (const { form, count, rename, menu } of results) {
      assert.equal(count, 2, `${form}: チャットが 2 か所に出る`);
      assert.deepEqual(rename.shown, [rename.at], `${form}: 名前の入力欄は押した行にだけ出る`);
      assert.deepEqual(menu.shown, [menu.at], `${form}: メニューの印は押した行にだけ出る`);
    }
  },
};
