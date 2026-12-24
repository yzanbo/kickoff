// ダイアログを開いたまま画面が替わる（別のチャットへ移る・ツールパネルを閉じる）と、そのダイアログも引っ込んで、替わった画面を触れる。戻ると、書きかけのまま出て、書いていた欄にピントが戻る。
// 残すと、見えないダイアログのせいで画面全体が押せない。だから、触れるかは本物のマウスで見る（画面の中から送ったクリックは、ダイアログの後ろにも届く）。
// メニューは、画面が替わったら閉じる（戻っても出さない）
import assert from "node:assert/strict";
import { tabNamed } from "../chatPanelView.mjs";
import { DB_DIALOG, DIALOGS, findInPalette, openDbDialog, settle, visible } from "../overlayView.mjs";

const SNIPPETS = "定型文";
const WRITTEN = "書きかけの名前";
const NAME_FIELD = `document.querySelector("dialog.db-connection-dialog input[type=text], dialog.db-connection-dialog input:not([type])")`;
const SEARCH_FIELD = `document.querySelector("main .board-search input")`;
/** 送信待ちのチャットの、定型文の列（列そのものと、ダイアログを開くボタン） */
const ROW = visible(".snippet-row");
const OPENER = visible(".snippet-row-tool");

/** 上に出ているダイアログが names だけになるまで待つ */
const waitDialogs = (ctx, names, label) => ctx.waitFor(`${DIALOGS}.join() === ${JSON.stringify(names.join())}`, label);

export default {
  name: "dialog-hidden-page",
  title: "ダイアログを開いたまま画面が替わると、ダイアログも引っ込んで替わった画面を触れ、戻ると書きかけのまま出る（メニューは残さない）",
  async setup(ctx) {
    const { projects, chats } = ctx.fixture;
    ctx.state.hash = (chatId) => `#/projects/${projects.alpha}/chats/${chatId}`;
    await ctx.open(ctx.state.hash(chats.queued));
    await ctx.waitFor(OPENER, "定型文の列が出る");
  },
  async act(ctx) {
    const { state } = ctx;
    const { chats } = ctx.fixture;
    /** そのチャットの画面へ移り、タブが表示中になるまで待つ */
    const go = async (chatId) => {
      await ctx.eval(`(location.hash = ${JSON.stringify(state.hash(chatId))}, 1)`);
      const { title } = (await ctx.api("GET", `/api/chats/${chatId}`)).chat;
      await ctx.waitFor(`${tabNamed(title)}?.getAttribute("aria-selected") === "true"`, `「${title}」の画面になる`);
    };

    // 別のチャットへ移って戻る
    await ctx.click(OPENER);
    await waitDialogs(ctx, [SNIPPETS], "定型文のダイアログが出る");
    await go(chats.long);
    await waitDialogs(ctx, [], "別のチャットへ移ると、ダイアログが引っ込む");
    await ctx.click(visible(`.workspaces a.chat-row[data-chat-id="${chats.pinned}"]`, `!el.closest("[inert]")`));
    await ctx.waitFor(`location.hash === ${JSON.stringify(state.hash(chats.pinned))}`, "替わった画面で、サイドバーの行を押せる");
    await go(chats.queued);
    await waitDialogs(ctx, [SNIPPETS], "戻ると、ダイアログがまた出る");
    await ctx.press("Escape");
    await waitDialogs(ctx, [], "Esc で閉じる");
    await go(chats.long);
    await go(chats.queued);
    await settle(ctx);
    state.reopened = await ctx.eval(DIALOGS);

    // メニューを開いたまま移って戻る
    await ctx.eval(`(() => { const el = ${ROW}; const { left, top } = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: left + 20, clientY: top + 10 })); return 1; })()`);
    await ctx.waitFor(`document.querySelector("[role=menu]")`, "定型文の列のメニューが出る");
    await go(chats.long);
    await ctx.waitFor(`!document.querySelector("[role=menu]")`, "別のチャットへ移ると、メニューが閉じる");
    await go(chats.queued);
    await settle(ctx);
    state.menus = await ctx.eval(`document.querySelectorAll("[role=menu]").length`);

    // ツールパネルを閉じて開く
    await openDbDialog(ctx);
    await ctx.click(NAME_FIELD);
    await ctx.page.send("Input.insertText", { text: WRITTEN });
    await findInPalette(ctx, "ツールパネル", "ツールパネルの開閉");
    await ctx.press("Enter");
    await waitDialogs(ctx, [], "ツールパネルを閉じると、ダイアログも引っ込む");
    await ctx.click(SEARCH_FIELD);
    state.searchFocused = await ctx.eval(`document.activeElement === ${SEARCH_FIELD}`);
    await ctx.press("b", { meta: true, alt: true });
    await waitDialogs(ctx, [DB_DIALOG], "ツールパネルを開くと、ダイアログがまた出る");
    state.written = await ctx.eval(`({ text: ${NAME_FIELD}.value, focused: document.activeElement === ${NAME_FIELD} })`);
  },
  async expect({ state }) {
    assert.deepEqual(state.reopened, [], "Esc で閉じたダイアログは、移って戻っても出ない");
    assert.equal(state.menus, 0, "メニューは、戻っても出ない");
    assert.equal(state.searchFocused, true, "ツールパネルを閉じたあと、ボードの検索の欄を押せる");
    assert.deepEqual(state.written, { text: WRITTEN, focused: true }, "ツールパネルを開き直すと、書きかけのまま出て、書いていた欄にピントが戻る");
  },
};
