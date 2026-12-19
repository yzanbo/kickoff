// 同じチャットがサイドバーの 2 か所に出るとき、Shift ＋クリックの範囲と ⇧↑ の起点は、押した行の位置で決まる（同じチャットの最初の行の位置ではない）。
// 形: 一覧の上の要対応と一覧（未読のチャット）・要対応だけで子と孫が親の外にも並ぶ（親 → 子 → 孫）・要対応「プロジェクト内」で孫が要対応の中の 2 か所に出る
import assert from "node:assert/strict";
import { inSidebar, openSidebar } from "../sidebarView.mjs";

/** 形（view は標準に重ねる見え方・folds は開く子の行の親・chat は 2 か所に出るチャット・nth は起点にする行（同じチャットの何番目。-1 は最後）） */
const FORMS = [
  { name: "一覧の上の要対応と一覧", view: {}, folds: [], chat: "unread", nth: -1 },
  { name: "要対応だけで親 → 子 → 孫", view: { waitingScope: "only" }, folds: ["waitParent", "waitChild"], chat: "waitGrandchild", nth: -1 },
  { name: "要対応「プロジェクト内」の孫", view: { waitingScope: "project" }, folds: ["waitParent", "waitChild"], chat: "waitGrandchild", nth: 1 },
];

const ids = (list) => `[...new Set(${list}.map((el) => Number(el.dataset.chatId)))].sort((a, b) => a - b)`;

/** ⌘ で起点の行を選び、そのすぐ上の行を Shift ＋クリックする（範囲は 2 行だけ） */
const shiftClick = (id, nth) => `
  const target = rowsOf(${id}).at(${nth});
  const all = rows();
  const i = all.indexOf(target);
  const prev = all[i - 1];
  click(target, { metaKey: true });
  await frame();
  click(prev, { shiftKey: true });
  await frame();
  return { count: rowsOf(${id}).length, picked: selected(), expected: ${ids("[target, prev]")} };`;

/** 起点の行で ⇧↑（起点の行とすぐ上の行を選ぶ）、続けていちばん上の行を Shift ＋クリックする（範囲は起点の行までの全部） */
const shiftKey = (id, nth) => `
  const target = rowsOf(${id}).at(${nth});
  const all = rows();
  const i = all.indexOf(target);
  target.focus();
  key(target, "ArrowUp", { shiftKey: true });
  await frame();
  const afterKey = selected();
  const keyExpected = ${ids("[target, all[i - 1]]")};
  click(rows()[0], { shiftKey: true });
  await frame();
  return { afterKey, keyExpected, picked: selected(), expected: ${ids("all.slice(0, i + 1)")} };`;

export default {
  name: "sidebar-twice-range",
  title: "同じチャットが 2 か所に出るとき、Shift の範囲と ⇧↑ の起点は押した行の位置",
  async setup() {},
  async act(ctx) {
    ctx.state.results = [];
    for (const form of FORMS) {
      const folds = form.folds.map((k) => `children:${ctx.fixture.chats[k]}`);
      const id = ctx.fixture.chats[form.chat];
      await openSidebar(ctx, form.view, folds);
      const click = await ctx.eval(inSidebar(shiftClick(id, form.nth)));
      await openSidebar(ctx, form.view, folds);
      const key = await ctx.eval(inSidebar(shiftKey(id, form.nth)));
      ctx.state.results.push({ form: form.name, click, key });
    }
  },
  async expect({ state: { results } }) {
    for (const { form, click, key } of results) {
      assert.ok(click.count >= 2, `${form}: チャットが 2 か所以上に出る（${click.count} か所）`);
      assert.deepEqual(click.picked, click.expected, `${form}: Shift ＋クリックの範囲は、⌘ で選んだ行からすぐ上の行まで`);
      assert.deepEqual(key.afterKey, key.keyExpected, `${form}: ⇧↑ で起点の行とすぐ上の行を選ぶ`);
      assert.deepEqual(key.picked, key.expected, `${form}: ⇧↑ の起点は押した行の位置（いちばん上までの Shift の範囲）`);
    }
  },
};
