// サイドバーの行で既読にして（⌘⇧U）行が消えたり描き直されたりしても、ピントは同じチャットの行へ移る。
// 形: 一覧の上の要対応の行を既読にすると、要対応から消えて一覧の同じチャットの行へ・並び順が状態順のとき一覧の行を既読にすると、
// 見出しが「未読」から替わって描き直された同じチャットの行へ。既読にしたチャットは終わりに未読へ戻す（API）
import assert from "node:assert/strict";
import { inSidebar, openSidebar } from "../sidebarView.mjs";

const FORMS = [
  { name: "一覧の上の要対応の行", view: {}, chat: "unread", nth: 0 },
  { name: "状態順の一覧の行", view: { chatOrder: "status" }, chat: "unread2", nth: -1 },
];

/** nth 番目の行で既読にし、その行が消えたあとのピントを返す */
const readAt = (id, nth) => `
  const target = rowsOf(${id}).at(${nth});
  const before = rowsOf(${id}).length;
  target.focus();
  key(target, "u", { metaKey: true, shiftKey: true });
  const t0 = performance.now();
  while (target.isConnected && performance.now() - t0 < 5000) await frame();
  // 消えた行のピントを移すのは、行が消えたのを見た次のフレーム（chatList の keepRowFocus）
  for (let i = 0; i < 5 && focusedId() === null; i++) await frame();
  const focused = document.activeElement;
  return { gone: !target.isConnected, before, after: rowsOf(${id}).length, focusedId: focusedId(), inInbox: Boolean(focused?.closest(".waiting-inbox")), same: focused === target };`;

export default {
  name: "sidebar-read-focus",
  title: "サイドバーの行で既読にして行が消えても、ピントは同じチャットの行へ移る",
  async setup() {},
  async act(ctx) {
    ctx.state.results = [];
    for (const form of FORMS) {
      const id = ctx.fixture.chats[form.chat];
      await openSidebar(ctx, form.view);
      ctx.state.results.push({ form: form.name, id, ...(await ctx.eval(inSidebar(readAt(id, form.nth)))) });
      await ctx.api("POST", `/api/chats/${id}/unseen`);
    }
  },
  async expect({ state: { results } }) {
    for (const { form, id, gone, before, after, focusedId, inInbox, same } of results) {
      assert.equal(before, 2, `${form}: 既読にする前は要対応と一覧の 2 か所に出る`);
      assert.equal(gone, true, `${form}: 既読にした行は消える（描き直される）`);
      assert.equal(after, 1, `${form}: 既読にしたあとは一覧の 1 か所だけ`);
      assert.equal(focusedId, id, `${form}: ピントは同じチャットの行へ移る`);
      assert.equal(inInbox, false, `${form}: 移った先は一覧の行`);
      assert.equal(same, false, `${form}: 移った先は描き直した行`);
    }
  },
  async cleanup(ctx) {
    // 途中で落ちても、既読にしたチャットを未読に戻す
    for (const form of FORMS) await ctx.api("POST", `/api/chats/${ctx.fixture.chats[form.chat]}/unseen`).catch(() => {});
  },
};
