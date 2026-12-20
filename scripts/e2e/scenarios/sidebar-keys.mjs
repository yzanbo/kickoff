// 長い一覧を段階に分けて描くとき、最初の行が見えた直後の ↓ で残りの行がそろい、最後から 2 番目の行で ↓ を押すと最後の行へ移り、最後の行の ↓ で先頭へ回り込む。
// 行の「…」・子チャットの開閉のボタンにピントがあるときは、↓ で先頭の行・↑ で最後の行へ移り、⌘⇧U は（選んでいなければ）何もしない
import assert from "node:assert/strict";
import { FAKE_CHATS, openLongList, sidebarCheckExpr } from "../longList.mjs";
import { inSidebar, openSidebar } from "../sidebarView.mjs";

/** 行の「…」と子チャットの開閉のボタン（画面の並びの行と同じく、横スライドの裏と閉じたまとまりの中を除く）にピントを当てて、キーを送る */
const BUTTON_KEYS = `
  const shown = (el) => !el.closest("[inert]") && !el.closest(".collapse:not(.open)");
  const buttons = {
    more: rows()[1].closest("li.chat-row-item").querySelector("button.chat-row-more"),
    children: [...document.querySelectorAll(".workspaces button.chat-children-toggle")].find(shown),
  };
  const results = [];
  for (const [name, button] of Object.entries(buttons)) {
    if (!button) { results.push({ name, found: false }); continue; }
    button.focus();
    key(button, "ArrowDown");
    const down = document.activeElement === rows()[0];
    button.focus();
    key(button, "ArrowUp");
    const up = document.activeElement === rows().at(-1);
    button.focus();
    const read = new KeyboardEvent("keydown", { key: "u", metaKey: true, shiftKey: true, bubbles: true, cancelable: true });
    button.dispatchEvent(read);
    await frame();
    results.push({ name, found: true, down, up, readTaken: read.defaultPrevented, picked: selected().length });
  }
  return results;`;

/** プロジェクトのチャットの未読の印（ID → 未読か） */
const unreadOf = async (ctx) => Object.fromEntries((await ctx.api("GET", `/api/projects/${ctx.fixture.projects.alpha}/chats`)).map((c) => [c.id, Boolean(c.unread)]));

export default {
  name: "sidebar-keys",
  title: "サイドバーの長い一覧で、まだ描いていない行にも ↓ で移れる（「…」・子の開閉のボタンからは先頭・最後へ）",
  async setup(ctx) {
    ctx.state.projectId = await openLongList(ctx);
  },
  async act(ctx) {
    ctx.state.result = await ctx.eval(
      sidebarCheckExpr(
        ctx.state.projectId,
        `const list = rows();
        list[0].focus();
        list[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
        const all = rows();
        const movedDown = document.activeElement === all[1];
        all.at(-2).focus();
        all.at(-2).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
        const reachedLast = document.activeElement === rows().at(-1);
        all.at(-1).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
        return { rowsAfterKey: all.length, movedDown, reachedLast, wrapped: document.activeElement === rows()[0] };`,
      ),
    );
    // 行の「…」・子チャットの開閉のボタン（決まったデータの、子のある親の行）にピントを当てたとき
    await openSidebar(ctx);
    ctx.state.unreadBefore = await unreadOf(ctx);
    ctx.state.buttons = await ctx.eval(inSidebar(BUTTON_KEYS));
    // 既読の切り替えは届くまでに時間がかかるので、少し待ってから未読の印を読み直す
    await new Promise((r) => setTimeout(r, 500));
    ctx.state.unreadAfter = await unreadOf(ctx);
  },
  async expect({ state: { result, buttons, unreadBefore, unreadAfter } }) {
    assert.ok(result.first < FAKE_CHATS, `開いた直後はまだ残りの行を描いていない（${result.first} 行）`);
    assert.ok(result.rowsAfterKey >= FAKE_CHATS, `↓ のあとに行がそろう（${result.rowsAfterKey} 行・開いた直後 ${result.first} 行）`);
    assert.equal(result.movedDown, true, "1 行目で ↓ を押すと 2 行目へ移る");
    assert.equal(result.reachedLast, true, "最後から 2 番目の行で ↓ を押すと最後の行へ移る");
    assert.equal(result.wrapped, true, "最後の行で ↓ を押すと先頭の行へ回り込む");
    for (const b of buttons) {
      assert.equal(b.found, true, `${b.name}: ボタンがある`);
      assert.equal(b.down, true, `${b.name}: ボタンにピントがあるときの ↓ は先頭の行へ移る`);
      assert.equal(b.up, true, `${b.name}: ボタンにピントがあるときの ↑ は最後の行へ移る`);
      assert.equal(b.readTaken, false, `${b.name}: 選んでいないときの ⌘⇧U は受けない`);
      assert.equal(b.picked, 0, `${b.name}: 何も選んでいない`);
    }
    assert.deepEqual(unreadAfter, unreadBefore, "ボタンにピントがあるときの ⌘⇧U で、どのチャットの既読も変わらない");
  },
};
