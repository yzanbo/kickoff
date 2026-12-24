// ポップオーバーの中から開いた確かめに答えても、ポップオーバーは開いたまま（答えたあとの一覧を見られるように）。
// 確かめはポップオーバーの外に出るので、中のクリックを「外側」とみなすと、答えた時点でポップオーバーが閉じる。押すのは本物のマウスで（閉じるかは mousedown で決まる）
import assert from "node:assert/strict";
import { DIALOGS, settle, visible } from "../overlayView.mjs";

const PILL = visible("button.composer-chip", `el.textContent.includes("子チャット")`);
const LIST = visible(".chip-popover");
const ARCHIVE = visible(".agent-list-row.child-chat-row button", `el.ariaLabel?.endsWith("をアーカイブ")`);
const CANCEL = visible("dialog.app-dialog button", `el.textContent.trim() === "キャンセル"`);

export default {
  name: "popover-confirm",
  title: "子チャットの一覧から開いた確かめに答えても、一覧は開いたまま",
  async setup(ctx) {
    const { projects, chats } = ctx.fixture;
    await ctx.open(`#/projects/${projects.alpha}/chats/${chats.parent}`);
    await ctx.waitFor(PILL, "子チャットのピルが出る");
  },
  async act(ctx) {
    await ctx.click(PILL);
    await ctx.waitFor(ARCHIVE, "子チャットの一覧に、アーカイブのボタンが出る");
    await ctx.click(ARCHIVE);
    await ctx.waitFor(CANCEL, "アーカイブの確かめが出る");
    await ctx.click(CANCEL);
    await ctx.waitFor(`${DIALOGS}.length === 0`, "確かめが閉じる");
    await settle(ctx);
    ctx.state.left = await ctx.eval(`!!(${LIST})`);
    await ctx.press("Escape");
    ctx.state.closed = await ctx.waitFor(`!(${LIST})`, "Esc で一覧が閉じる");
  },
  async expect({ state }) {
    assert.equal(state.left, true, "確かめに答えたあとも、一覧は開いたまま");
    assert.equal(state.closed, true, "一覧は、次の Esc で閉じる");
  },
};
