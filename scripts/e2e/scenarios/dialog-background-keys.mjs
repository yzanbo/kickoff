// ダイアログを開いている間は、後ろの画面を動かすキーが効かない（見えない所で、チャットが増えたり画面が移ったりしないように）。上に重ねて開く ⌘K・⇧⌘A は効き、
// 選ぶと下のダイアログも閉じて、替わった画面が見える。入力のダイアログ（DB の接続）は、書いてあれば残し、書いていなければ閉じる
import assert from "node:assert/strict";
import { DB_DIALOG, DIALOGS, findInPalette, openDbDialog, settle, visible, writeDbName } from "../overlayView.mjs";

const SETTINGS = `document.querySelector("dialog.tabbed-dialog:modal")`;

/** 後ろの画面のうち、キーで変わる所（開いている画面・タブの数・ツールパネル・会話の中の検索） */
const BEHIND = `({
  hash: location.hash,
  tabs: document.querySelectorAll(".board-panel [role=tab]").length,
  toolPanel: document.querySelector("aside.tool-panel")?.classList.contains("open") ?? null,
  find: !!document.activeElement?.closest(".chat-find"),
})`;

/** 後ろの画面を動かすキー */
const KEYS = [
  ["⌘N", "n", { meta: true }],
  ["⌘W", "w", { meta: true }],
  ["⌘[", "[", { meta: true }],
  ["⌘2", "2", { meta: true }],
  ["⌘F", "f", { meta: true }],
  ["⌃Tab", "Tab", { ctrl: true }],
  ["⌥⌘B", "b", { meta: true, alt: true }],
];

const openSettings = async (ctx) => {
  await ctx.press(",", { meta: true });
  await ctx.waitFor(SETTINGS, "設定が開く");
};

/** 選んで、chatId のチャットの画面になるまで待ち、残っているダイアログを返す */
const choose = async (ctx, chatId) => {
  await ctx.press("Enter");
  await ctx.waitFor(`location.hash === ${JSON.stringify(ctx.state.hash(chatId))}`, "選んだチャットの画面になる");
  await settle(ctx);
  return ctx.eval(DIALOGS);
};

/** ⇧⌘A の一覧で text を探し、選べるまで待つ */
const findActive = async (ctx, text) => {
  await ctx.press("a", { meta: true, shift: true });
  await ctx.waitFor(`document.activeElement?.matches("dialog.active-chats-list input")`, "⇧⌘A の探す欄にピントが来る");
  await ctx.page.send("Input.insertText", { text });
  await ctx.waitFor(`document.querySelector("dialog.active-chats-list [aria-selected=true]")?.textContent.includes(${JSON.stringify(text)})`, `「${text}」が選ばれる`);
};

export default {
  name: "dialog-background-keys",
  title: "設定を開いている間は後ろの画面を動かすキーが効かず、⌘K・⇧⌘A で選ぶと設定も閉じて選んだ画面が見える（入力のダイアログは、書いてあれば残り、書いていなければ閉じる）",
  async setup(ctx) {
    const { projects, chats } = ctx.fixture;
    ctx.state.hash = (chatId) => `#/projects/${projects.alpha}/chats/${chatId}`;
    // ⌘[ で戻れる画面を作ってから開く
    await ctx.open(ctx.state.hash(chats.long));
    await ctx.waitFor(visible(".composer-field"), "チャットの画面が出る");
    await ctx.eval(`(location.hash = ${JSON.stringify(ctx.state.hash(chats.queued))}, 1)`);
    await ctx.waitFor(visible(".snippet-row-tool"), "送信待ちのチャットの画面になる");
  },
  async act(ctx) {
    const { state } = ctx;
    const { chats } = ctx.fixture;
    await openSettings(ctx);
    state.before = await ctx.eval(BEHIND);
    state.pressed = [];
    for (const [name, key, mods] of KEYS) {
      await ctx.press(key, mods);
      await settle(ctx);
      state.pressed.push([name, await ctx.eval(BEHIND), await ctx.eval(`${DIALOGS}.length`)]);
    }
    await findInPalette(ctx, "固定したチャット");
    state.palette = await choose(ctx, chats.pinned);
    await openSettings(ctx);
    await findActive(ctx, "もう 1 つの未読");
    state.activeChats = await choose(ctx, chats.unread2);
    // 閉じたあとは、同じキーが効く（上で効かなかったのが、キーの送り損ねでないことも見る）
    await ctx.press("[", { meta: true });
    await ctx.waitFor(`location.hash === ${JSON.stringify(state.hash(chats.pinned))}`, "設定が閉じたあとの ⌘[ は、前の画面に戻る");

    await openDbDialog(ctx);
    await findInPalette(ctx, "もう 1 つの未読");
    state.blankDialog = await choose(ctx, chats.unread2);
    await openDbDialog(ctx);
    await writeDbName(ctx, "書きかけの名前");
    await findActive(ctx, "未読のチャット");
    state.draftDialog = await choose(ctx, chats.unread);
  },
  async expect({ state }) {
    for (const [name, behind, dialogs] of state.pressed) {
      assert.deepEqual(behind, state.before, `設定を開いている間の ${name} は、後ろの画面に効かない`);
      assert.equal(dialogs, 1, `${name} を押しても、設定は開いたまま`);
    }
    assert.deepEqual(state.palette, [], "⌘K で選ぶと、設定も閉じる");
    assert.deepEqual(state.activeChats, [], "⇧⌘A で選ぶと、設定も閉じる");
    assert.deepEqual(state.blankDialog, [], "何も書いていない入力のダイアログは閉じる");
    assert.deepEqual(state.draftDialog, [DB_DIALOG], "書きかけを持つダイアログは残る");
  },
  async cleanup(ctx) {
    // 開いて既読になったチャットを、未読に戻す（開いたままだと、またすぐ既読になるので、先に離れる）
    const { unread, unread2 } = ctx.fixture.chats;
    await ctx.open(`#/projects/${ctx.fixture.projects.alpha}`);
    for (const chatId of [unread, unread2]) await ctx.api("POST", `/api/chats/${chatId}/unseen`);
  },
};
