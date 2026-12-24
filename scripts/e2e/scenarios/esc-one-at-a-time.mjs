// 重ねて開いたものは、Esc 1 回につき、いちばん上の 1 つだけが閉じる（裏のポップオーバー・右の欄・選んだものは残る）。箱の中の欄は、箱より先に受ける。右の欄だけは、ピントが中にあるときに受ける。
// Esc は本物のキーで押す（ダイアログを閉じるのはブラウザの動きなので、画面の中から送ったキーでは確かめられない）。始めている間の場面は、マウスも本物で押す（押した所と、ピントの動きで決まるため）
import assert from "node:assert/strict";
import { MENU_HELPER, inSidebar, openSidebar, until } from "../sidebarView.mjs";

/** 開いているもの・選んでいるものの名前を、先に閉じるものから並べる（画面の中で使う文） */
const SHOWN = `
  const LOOKS = [
    ["メニュー", "[role=menu]"],
    ["名前の書き直し", ".workspaces .chat-row.renaming"],
    ["選んだ文のボタン", ".selection-attach"],
    ["名前の欄", ".popover .inline-name"],
    ["⌘K", "dialog.palette[open]"],
    ["設定", "dialog.tabbed-dialog[open]"],
    ["ポップオーバー", ".popover"],
    ["送信待ちの行", ".queued-row.selected"],
    ["右の欄", ".agent-panel.open"],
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

/** Esc を 1 回押しても何も閉じないはずのとき: 3 フレーム待ち、残っているものを返す */
async function escapeNothing(ctx) {
  await ctx.press("Escape");
  return ctx.eval(inSidebar(`${SHOWN} await frame(); await frame(); await frame(); return shown();`));
}

/** サイドバーの ⚙ のポップオーバーを開く（画面の中で使う文） */
const OPEN_TUNER = `document.querySelector("button.sidebar-view-icon[aria-label='見え方を調整']").click();`;

/** 会話の初めの文を選ぶ（選び終えた知らせも送る。画面の中で使う文） */
const PICK_TEXT = `
  const texts = document.createTreeWalker(document.querySelector(".chat-page [data-quotable]"), NodeFilter.SHOW_TEXT);
  while (texts.nextNode().textContent.trim() === "") {}
  getSelection().selectAllChildren(texts.currentNode.parentElement);
  texts.currentNode.parentElement.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
`;

/** タスクの 1 件の「次にやること」の枠の、頼むポップオーバーを開くボタン（要素を返す式） */
const START_OPENER = `document.querySelector(".task-next button[aria-haspopup=dialog]")`;

/** つないだチャットの見出しからタスクの 1 件を開く（画面の中で使う文）。始める頼みは、コアへ送らずに待たせ、failStart() で断られたことにする */
const openTask = (chatId) => `
  const send = window.fetch;
  window.fetch = (url, init) =>
    /\\/tasks\\//.test(String(url)) && (init?.method ?? "GET") !== "GET"
      ? new Promise((resolve) => { window.failStart = () => { window.fetch = send; resolve(Response.json({ error: "断られました" }, { status: 409 })); }; })
      : send(url, init);
  rowsOf(${chatId})[0].click();
  ${until(`document.querySelector(".chat-task-number-chip")`, "見出しにタスクの番号が出る")}
  document.querySelector(".chat-task-number-chip").click();
  ${until(START_OPENER, "頼むボタンが出る")}
`;

/** サイドバーのそのチャットの行・頼むポップオーバーの見出しと始めるボタン（要素を返す式） */
const rowOf = (chatId) => `document.querySelector(".workspaces a.chat-row[data-chat-id='${chatId}']")`;
const START_TITLE = `document.querySelector(".task-start-pop .popover-title")`;
const START_BUTTON = `document.querySelector(".task-start-pop button.btn-primary:not(:disabled)")`;
/** 送信待ちの一覧が開いているか（決まったデータは 3 件）と、その n 番目の行（要素を返す式） */
const QUEUE_OPEN = `document.querySelectorAll(".queued-list .queued-row").length === 3`;
const queuedRowAt = (n) => `document.querySelectorAll(".queued-list .queued-row .queued-text")[${n}]`;

export default {
  name: "esc-one-at-a-time",
  title: "重ねて開いたもの・選んだものは、Esc 1 回につき 1 つだけ、上から順に閉じる",
  async setup(ctx) {
    const { projects, chats } = ctx.fixture;
    // 初めからあるビューと違う見え方にする（同じだと「今のビューを新規保存」を押せない）
    await openSidebar(ctx, { chatCompact: true }, [], `#/projects/${projects.alpha}/chats/${chats.queued}`);
    await ctx.waitFor(`document.querySelector(".queued-messages .queued-count")`, "送信待ちの見出しが出る");
  },
  async act(ctx) {
    const { chats } = ctx.fixture;
    const { state: out } = ctx;
    const pickChats = `for (const id of ${JSON.stringify([chats.task, chats.unread])}) { click(rowsOf(id)[0], { metaKey: true }); await frame(); }`;
    const twice = async () => [await escape(ctx), await escape(ctx)];
    const thrice = async () => [...(await twice()), await escape(ctx)];

    await show(ctx, ["ポップオーバー"], OPEN_TUNER);
    await show(ctx, ["メニュー", "ポップオーバー"], `document.querySelector(".popover button[aria-haspopup=menu]").click();`);
    out.menu = await twice();

    await show(ctx, ["ポップオーバー"], OPEN_TUNER);
    await show(ctx, ["名前の欄", "ポップオーバー"], `[...document.querySelectorAll(".popover button")].find((b) => b.textContent.includes("今のビューを新規保存")).click();`);
    out.naming = await twice();

    await show(ctx, ["ポップオーバー"], OPEN_TUNER);
    await ctx.press("k", { meta: true });
    await show(ctx, ["⌘K", "ポップオーバー"]);
    out.palette = await twice();

    await ctx.press(",", { meta: true });
    await show(ctx, ["設定"]);
    await ctx.press("k", { meta: true });
    await show(ctx, ["⌘K", "設定"]);
    await show(ctx, ["メニュー", "⌘K", "設定"], `${MENU_HELPER} await menuItem(document.querySelector("dialog.palette[open] [role=option]"), "");`);
    out.dialogs = await thrice();

    await show(ctx, ["選んだチャット"], pickChats);
    await show(ctx, ["ポップオーバー", "選んだチャット"], OPEN_TUNER);
    await show(ctx, ["ポップオーバー", "選んだチャット"], `document.querySelector(".popover button").focus();`);
    out.picked = await twice();

    await show(ctx, ["右の欄"], `document.querySelector("button[aria-label='右の欄を開く']").click();`);
    await show(ctx, ["右の欄", "選んだチャット"], `${pickChats} document.querySelector(".agent-panel.open button").focus();`);
    out.side = await twice();
    await show(ctx, ["右の欄"], `document.querySelector("button[aria-label='右の欄を開く']").click();`);
    await show(ctx, ["右の欄", "選んだチャット"], `${pickChats} rowsOf(${chats.task})[0].focus();`);
    out.outsideSide = await escape(ctx);
    await show(ctx, [], `document.querySelector("button[aria-label='右の欄を閉じる']").click();`);

    await ctx.eval(`(document.querySelector(".queued-messages button[title^='送信待ちの一覧を開く']").click(), 1)`);
    await ctx.waitFor(QUEUE_OPEN, "送信待ちの一覧が開く");
    await show(ctx, ["送信待ちの行"], `for (const row of [...document.querySelectorAll(".queued-list .queued-row")].slice(0, 2)) { click(row.querySelector(".queued-text"), { metaKey: true }); await frame(); }`);
    await show(ctx, ["ポップオーバー", "送信待ちの行"], OPEN_TUNER);
    out.queued = await twice();

    await show(ctx, ["選んだ文のボタン"], PICK_TEXT);
    await show(ctx, ["メニュー", "選んだ文のボタン"], `${until(`document.querySelector(".selection-note")`, "「ノート ▾」が出る")} document.querySelector(".selection-note").click();`);
    out.quote = [await escape(ctx)];
    await show(ctx, ["選んだ文のボタン"], `document.querySelector(".selection-attach button").focus();`);
    out.quote.push(await escape(ctx));

    await show(ctx, [], openTask(chats.task));
    for (const id of [chats.task, chats.unread]) await ctx.click(rowOf(id), { meta: true });
    await ctx.click(START_OPENER);
    await ctx.waitFor(START_BUTTON, "始めるボタンを押せる");
    // 続けて 2 回押しても、後ろを触ったとは数えない（2 回目は、もう押せないボタンに当たる）
    await ctx.click(START_BUTTON, { times: 2 });
    await ctx.waitFor("window.failStart", "始めるよう頼む");
    await show(ctx, ["ポップオーバー", "選んだチャット"]);
    out.starting = [await escapeNothing(ctx)];
    await ctx.press("k", { meta: true });
    await show(ctx, ["⌘K", "ポップオーバー", "選んだチャット"]);
    out.starting.push(await escape(ctx), await escapeNothing(ctx));
    await ctx.click(START_TITLE);
    out.starting.push(await escapeNothing(ctx));
    // 後ろの画面を触ったら、そこが受ける（選んだチャットの行・名前の欄・ピントを受けない送信待ちの行）
    await ctx.click(rowOf(chats.unread2), { meta: true });
    out.behind = [await escape(ctx)];
    await ctx.click(START_TITLE);
    await show(ctx, ["名前の書き直し", "ポップオーバー"], `${MENU_HELPER} (await menuItem(rowsOf(${chats.task})[0], "名前を変更")).click();`);
    out.behind.push(await escape(ctx));
    await show(ctx, ["ポップオーバー"], `rowsOf(${chats.queued})[0].click();`);
    await ctx.waitFor(QUEUE_OPEN, "送信待ちの一覧が出る");
    await ctx.click(queuedRowAt(0), { meta: true });
    await show(ctx, ["ポップオーバー", "送信待ちの行"]);
    await ctx.click(START_TITLE);
    out.starting.push(await escapeNothing(ctx));
    await ctx.click(queuedRowAt(1), { meta: true });
    out.behind.push(await escape(ctx));
    await show(ctx, ["ポップオーバー", "選んだチャット"], `${pickChats} rowsOf(${chats.task})[0].focus();`);
    await ctx.press("k", { meta: true });
    await show(ctx, ["⌘K", "ポップオーバー", "選んだチャット"]);
    await show(ctx, ["⌘K", "ポップオーバー", "選んだチャット"], `window.failStart(); ${until(`document.querySelector(".task-start-pop").textContent.includes("断られました")`, "始められなかった理由が出る")}`);
    out.failed = await thrice();
  },
  async expect({ state: out }) {
    assert.deepEqual(out.menu, [["ポップオーバー"], []], "ポップオーバーの中から開いたメニューだけが閉じ、次の Esc でポップオーバーが閉じる");
    assert.deepEqual(out.naming, [["ポップオーバー"], []], "ポップオーバーの中の名前の欄だけがやめになり、次の Esc でポップオーバーが閉じる");
    assert.deepEqual(out.palette, [["ポップオーバー"], []], "上に出した ⌘K だけが閉じ、裏のポップオーバーは次の Esc で閉じる");
    assert.deepEqual(out.dialogs, [["⌘K", "設定"], ["設定"], []], "設定の上に出した ⌘K の、中のメニュー・⌘K・設定の順に 1 つずつ閉じる");
    assert.deepEqual(out.picked, [["選んだチャット"], []], "ポップオーバーの中のボタンにピントがあっても、ポップオーバーだけが閉じ、選んだチャットは次の Esc で外れる");
    assert.deepEqual(out.side, [["選んだチャット"], []], "ピントが右の欄にあれば、欄だけが閉じ、選んだチャットは次の Esc で外れる");
    assert.deepEqual(out.outsideSide, ["右の欄"], "ピントが右の欄の外なら、選んだチャットだけが外れ、欄は残る");
    assert.deepEqual(out.queued, [["送信待ちの行"], []], "ポップオーバーだけが閉じ、選んだ送信待ちの行は次の Esc で外れる");
    assert.deepEqual(out.quote, [["選んだ文のボタン"], []], "選んだ文のボタンから開いたメニューだけが閉じ、ボタンは（ピントが中にあっても）次の Esc で消える");
    assert.deepEqual(
      out.starting,
      [...Array(4).fill(["ポップオーバー", "選んだチャット"]), ["ポップオーバー", "送信待ちの行"]],
      "始めている間は、上に出した ⌘K だけが閉じ、ポップオーバーも、後ろで選んだものもそのまま（始めた直後・⌘K・そのあと・ポップオーバーの中を押したあと・後ろを触ってからまた中を押したあと）",
    );
    assert.deepEqual(out.behind, [["ポップオーバー"], ["ポップオーバー"], ["ポップオーバー"]], "始めている間も、後ろの画面（選んだチャットの行・名前の欄・送信待ちの行）を触っていれば、そこが受ける");
    assert.deepEqual(out.failed, [["ポップオーバー", "選んだチャット"], ["選んだチャット"], []], "始められなかったあとも、始めている間に出した ⌘K のほうが先に閉じる");
  },
};
