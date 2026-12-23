// 重ねて開いたものは、Esc 1 回につき、いちばん上の 1 つだけが閉じる（裏のポップオーバー・右の欄・選んだものは残る）。右の欄だけは、ピントが中にあるときに受ける。
// Esc は本物のキーで押す（ダイアログを閉じるのはブラウザの動きなので、画面の中から送ったキーでは確かめられない）
import assert from "node:assert/strict";
import { inSidebar, openSidebar, until } from "../sidebarView.mjs";

/** 開いているもの・選んでいるものの名前を、先に閉じるものから並べる（画面の中で使う文） */
const SHOWN = `
  const LOOKS = [
    ["ダイアログ", "dialog[open]"],
    ["メニュー", "[role=menu]"],
    ["ポップオーバー", ".popover"],
    ["右の欄", ".agent-panel.open"],
    ["送信待ちの行", ".queued-row.selected"],
    ["選んだチャット", ".workspaces a.chat-row.multi-selected"],
  ];
  const shown = () => LOOKS.filter(([, selector]) => document.querySelector(selector)).map(([name]) => name);
`;

/** 画面の中で body を流し、want（先に閉じるものから）だけが出ている様子になるまで待つ */
const show = (ctx, want, body = "") =>
  ctx.eval(inSidebar(`${SHOWN} ${body} ${until(`shown().join() === ${JSON.stringify(want.join())}`, `${want.join("・")}だけが出る`)} return 1;`));

/** Esc を 1 回押し、残っているものを返す（1 回で 2 つ閉じたときも見えるように、変わってからもう 2 フレーム待つ） */
async function escape(ctx) {
  const before = await ctx.eval(inSidebar(`${SHOWN} return shown().join();`));
  await ctx.press("Escape");
  return ctx.eval(inSidebar(`${SHOWN} ${until(`shown().join() !== ${JSON.stringify(before)}`, "Esc で何かが閉じる")} await frame(); await frame(); return shown();`));
}

/** サイドバーの ⚙ のポップオーバーを開く（画面の中で使う文） */
const OPEN_TUNER = `document.querySelector("button.sidebar-view-icon[aria-label='見え方を調整']").click();`;

export default {
  name: "esc-one-at-a-time",
  title: "重ねて開いたもの・選んだものは、Esc 1 回につき 1 つだけ、上から順に閉じる",
  async setup(ctx) {
    const { projects, chats } = ctx.fixture;
    await openSidebar(ctx, {}, [], `#/projects/${projects.alpha}/chats/${chats.queued}`);
    await ctx.waitFor(`document.querySelector(".queued-messages .queued-count")`, "送信待ちの見出しが出る");
  },
  async act(ctx) {
    const { chats } = ctx.fixture;
    const { state: out } = ctx;
    const pickChats = `for (const id of ${JSON.stringify([chats.task, chats.unread])}) { click(rowsOf(id)[0], { metaKey: true }); await frame(); }`;
    const twice = async () => [await escape(ctx), await escape(ctx)];

    await show(ctx, ["ポップオーバー"], OPEN_TUNER);
    await show(ctx, ["メニュー", "ポップオーバー"], `document.querySelector(".popover button[aria-haspopup=menu]").click();`);
    out.menu = await twice();

    await show(ctx, ["ポップオーバー"], OPEN_TUNER);
    await ctx.press("k", { meta: true });
    await show(ctx, ["ダイアログ", "ポップオーバー"]);
    out.palette = await twice();

    await show(ctx, ["選んだチャット"], pickChats);
    await show(ctx, ["ポップオーバー", "選んだチャット"], OPEN_TUNER);
    out.picked = await twice();

    await show(ctx, ["右の欄"], `document.querySelector("button[aria-label='右の欄を開く']").click();`);
    await show(ctx, ["右の欄", "選んだチャット"], `${pickChats} document.querySelector(".agent-panel.open button").focus();`);
    out.side = await twice();
    await show(ctx, ["右の欄"], `document.querySelector("button[aria-label='右の欄を開く']").click();`);
    await show(ctx, ["右の欄", "選んだチャット"], `${pickChats} rowsOf(${chats.task})[0].focus();`);
    out.outsideSide = await escape(ctx);
    await show(ctx, [], `document.querySelector("button[aria-label='右の欄を閉じる']").click();`);

    await ctx.eval(`(document.querySelector(".queued-messages button[title^='送信待ちの一覧を開く']").click(), 1)`);
    await ctx.waitFor(`document.querySelectorAll(".queued-list .queued-row").length === 3`, "送信待ちの一覧が開く");
    await show(ctx, ["送信待ちの行"], `for (const row of [...document.querySelectorAll(".queued-list .queued-row")].slice(0, 2)) { click(row.querySelector(".queued-text"), { metaKey: true }); await frame(); }`);
    await show(ctx, ["ポップオーバー", "送信待ちの行"], OPEN_TUNER);
    out.queued = await twice();
  },
  async expect({ state: out }) {
    assert.deepEqual(out.menu, [["ポップオーバー"], []], "ポップオーバーの中から開いたメニューだけが閉じ、次の Esc でポップオーバーが閉じる");
    assert.deepEqual(out.palette, [["ポップオーバー"], []], "上に出した ⌘K だけが閉じ、裏のポップオーバーは次の Esc で閉じる");
    assert.deepEqual(out.picked, [["選んだチャット"], []], "ポップオーバーだけが閉じ、選んだチャットは次の Esc で外れる");
    assert.deepEqual(out.side, [["選んだチャット"], []], "ピントが右の欄にあれば、欄だけが閉じ、選んだチャットは次の Esc で外れる");
    assert.deepEqual(out.outsideSide, ["右の欄"], "ピントが右の欄の外なら、選んだチャットだけが外れ、欄は残る");
    assert.deepEqual(out.queued, [["送信待ちの行"], []], "ポップオーバーだけが閉じ、選んだ送信待ちの行は次の Esc で外れる");
  },
};
