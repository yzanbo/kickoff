// 同じチャットがサイドバーの何か所にも出るとき、名前の変更の入力欄と「…」のメニューの印は押した行にだけ、並べ替えの子にする枠は重ねた行にだけ出る。
// 形: 一覧の上の要対応と一覧（未読のチャット）・要対応「プロジェクト内」と一覧（要対応の親チャット）・同じ置き場で孫が 2 か所に出る 2 つの形
// （要対応だけで親の下と親の外の子の下・要対応「プロジェクト内」で 2 か所の子の下）。それぞれ出た所すべてで見る。
// 枠は、要対応だけで 2 か所に出る要対応の子へ、ひ孫を重ねて見る
import assert from "node:assert/strict";
import { inSidebar, inSidebarDrag, openSidebar } from "../sidebarView.mjs";

/** 形（view は標準に重ねる見え方・folds は開く子の行の親・chat は何か所にも出るチャット・count は出る数） */
const FORMS = [
  { name: "一覧の上の要対応と一覧", view: {}, folds: [], chat: "unread", count: 2 },
  { name: "要対応「プロジェクト内」と一覧", view: { waitingScope: "project" }, folds: [], chat: "waitParent", count: 2 },
  { name: "要対応だけで、親の下と親の外の子の下の孫", view: { waitingScope: "only" }, folds: ["waitParent", "waitChild"], chat: "waitGrandchild", count: 2 },
  { name: "要対応「プロジェクト内」で、2 か所の子の下と一覧の孫", view: { waitingScope: "project" }, folds: ["waitParent", "waitChild"], chat: "waitGrandchild", count: 3 },
];

/** 子にする枠を見る形（from の行を、何か所にも出る over の行それぞれへ重ねる） */
const DRAG_FORM = { name: "要対応だけで、2 か所に出る要対応の子へひ孫を重ねる", view: { waitingScope: "only" }, folds: ["waitParent", "waitChild", "waitGrandchild"], from: "waitGreatGrandchild", over: "waitChild", count: 2 };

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
  title: "同じチャットが何か所にも出るとき、名前の変更とメニューの印は押した行にだけ、子にする枠は重ねた行にだけ出る",
  async setup() {},
  async act(ctx) {
    const { chats } = ctx.fixture;
    const foldsOf = (form) => form.folds.map((k) => `children:${chats[k]}`);
    ctx.state.results = [];
    for (const form of FORMS) {
      const id = chats[form.chat];
      await openSidebar(ctx, form.view, foldsOf(form));
      const count = await ctx.eval(inSidebar(`return rowsOf(${id}).length;`));
      // 出る数が違うとき（決まったデータの未読が前の確かめで変わったなど）は、押す行がないので先に落とす
      assert.equal(count, form.count, `${form.name}: チャットが ${form.count} か所に出る（決まったデータの未読が残っているか）`);
      for (let nth = 0; nth < count; nth++) {
        const rename = await ctx.eval(inSidebar(`${UNTIL} ${renameAt(id, nth)}`));
        const menu = await ctx.eval(inSidebar(`${UNTIL} ${menuAt(id, nth)}`));
        ctx.state.results.push({ form: `${form.name}（${nth + 1} か所目）`, rename, menu });
      }
    }
    // ひ孫をつかみ、何か所にも出る要対応の子の行それぞれへ重ねて、子にする枠（data-drop="into"）の出た行を見る（落とさずにやめる）
    await openSidebar(ctx, DRAG_FORM.view, foldsOf(DRAG_FORM));
    ctx.state.drags = await ctx.eval(
      inSidebarDrag(`${LIS}
        const out = [];
        for (let nth = 0; nth < rowsOf(${chats[DRAG_FORM.over]}).length; nth++) {
          const target = rowsOf(${chats[DRAG_FORM.over]})[nth];
          const d = drag(rowsOf(${chats[DRAG_FORM.from]})[0]);
          const accepted = await d.over(target);
          const marks = [...document.querySelectorAll(".workspaces [data-drop]")].filter((el) => !el.closest("[inert]")).map((el) => ({ at: lis().indexOf(el.closest("li")), drop: el.dataset.drop }));
          await d.end();
          out.push({ at: lis().indexOf(target.closest("li")), accepted, marks });
        }
        return out;`),
    );
  },
  async expect({ state: { results, drags } }) {
    for (const { form, rename, menu } of results) {
      assert.deepEqual(rename.shown, [rename.at], `${form}: 名前の入力欄は押した行にだけ出る`);
      assert.deepEqual(menu.shown, [menu.at], `${form}: メニューの印は押した行にだけ出る`);
    }
    assert.equal(drags.length, DRAG_FORM.count, `${DRAG_FORM.name}: 子が ${DRAG_FORM.count} か所に出る`);
    for (const [i, { at, accepted, marks }] of drags.entries()) {
      assert.equal(accepted, true, `${DRAG_FORM.name}（${i + 1} か所目）: 重ねた行の子にできる`);
      assert.deepEqual(marks, [{ at, drop: "into" }], `${DRAG_FORM.name}（${i + 1} か所目）: 子にする枠は重ねた行にだけ出る`);
    }
  },
};
