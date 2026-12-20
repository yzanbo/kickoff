// サイドバーの行で名前を変え始め（Enter）、Esc でやめても Enter で決めても、ピントは同じ行（同じ位置の同じチャットの行）へ戻る。
// Enter では名前を変えずに決める（チャットの名前は変わらない）。形: 一覧だけに出る行・一覧の上の要対応と一覧の 2 か所に出るチャットの一覧の行・
// 子の開閉を開いた親の行（名前を変えている間も、子と孫の行が出たまま）
import assert from "node:assert/strict";
import { inSidebar, openSidebar } from "../sidebarView.mjs";

/** 形（folds は開く子の行の親・keeps は名前を変えている間も出ている行のチャット） */
const FORMS = [
  { name: "一覧だけの行", chat: "queued", nth: 0, folds: [], keeps: [] },
  { name: "2 か所に出るチャットの一覧の行", chat: "unread", nth: 1, folds: [], keeps: [] },
  { name: "子の開閉を開いた親の行", chat: "parent", nth: 0, folds: ["parent", "child"], keeps: ["child", "grandchild"] },
];

/** nth 番目の行で名前を変え始め、endKey で終えたあとのピント（行の位置とチャット）と、名前を変えている間に出ていた行のチャットを返す */
const renameEnd = (id, nth, endKey) => `
  const lis = () => [...document.querySelectorAll(".workspaces li.chat-row-item")].filter((li) => !li.closest("[inert]"));
  const until = async (cond, label) => { const t0 = performance.now(); while (!cond()) { if (performance.now() - t0 > 5000) throw new Error(label + " にならない"); await frame(); } };
  const target = rowsOf(${id})[${nth}];
  const at = lis().indexOf(target.closest("li"));
  target.focus();
  key(target, "Enter");
  await until(() => document.querySelector(".workspaces .chat-row.renaming input"), "名前の入力欄が出る");
  const during = rows().map((el) => Number(el.dataset.chatId));
  const input = document.querySelector(".workspaces .chat-row.renaming input");
  input.focus();
  key(input, ${JSON.stringify(endKey)});
  await until(() => !document.querySelector(".workspaces .chat-row.renaming"), "名前の入力欄が閉じる");
  await until(() => focusedId() !== null, "行にピントが戻る");
  return { at, during, focusedAt: lis().indexOf(document.activeElement.closest("li")), focusedId: focusedId() };`;

export default {
  name: "sidebar-rename-focus",
  title: "サイドバーの行の名前の変更を Esc・Enter で終えると、ピントは同じ行へ戻り、変えている間も子と孫の行は出たまま",
  async setup() {},
  async act(ctx) {
    ctx.state.results = [];
    for (const form of FORMS) {
      const id = ctx.fixture.chats[form.chat];
      ctx.state.before ??= {};
      ctx.state.before[id] = (await ctx.api("GET", `/api/chats/${id}`)).chat.title;
      const folds = form.folds.map((k) => `children:${ctx.fixture.chats[k]}`);
      const keeps = form.keeps.map((k) => ctx.fixture.chats[k]);
      for (const endKey of ["Escape", "Enter"]) {
        await openSidebar(ctx, {}, folds);
        ctx.state.results.push({ form: `${form.name}（${endKey}）`, id, keeps, ...(await ctx.eval(inSidebar(renameEnd(id, form.nth, endKey)))) });
      }
    }
  },
  async expect(ctx) {
    for (const { form, id, keeps, during, at, focusedAt, focusedId } of ctx.state.results) {
      for (const keep of keeps) assert.ok(during.includes(keep), `${form}: 名前を変えている間も、子と孫の行（${keep}）が出ている`);
      assert.equal(focusedId, id, `${form}: ピントは同じチャットの行へ戻る`);
      assert.equal(focusedAt, at, `${form}: ピントは名前を変えた行と同じ位置の行へ戻る`);
    }
    for (const [id, title] of Object.entries(ctx.state.before)) assert.equal((await ctx.api("GET", `/api/chats/${id}`)).chat.title, title, "名前は変わらない");
  },
};
