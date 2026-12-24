// 一番下まで見たら既読にする設定で、チャットの見え方・フォーカス・スクロールによって、サイドバーの印が既読に変わるか・未読のまま残るか。
// 形: フォーカスなしで開くだけ → 未読・そのままスクロール → 既読・ツールパネルの最大化で隠れたまま開く → 未読・最大化を戻す → 既読・
// 見えているまま未読が付くだけ → 未読。フォーカスは document.hasFocus を差し替えて作る（開発版のウィンドウを前に出さない）
import assert from "node:assert/strict";
import { rendererModule } from "../../devtools/cdp.mjs";

const TIMELINE = (id) => `[...document.querySelectorAll(".timeline")].find((el) => el.closest(".chat-page")?.dataset.chatId === "${id}")`;
const STATE = (id) => `document.querySelector('.workspaces a.chat-row[data-chat-id="${id}"] .status-slot')?.dataset.state`;
/** 既読にならないことを見るために待つ長さ（操作が落ち着くのを待つ SETTLE_MS と、送って知らせが届くまでより長く） */
const STAYS_MS = 800;

const focus = (on) => (on ? `(delete document.hasFocus, window.dispatchEvent(new Event("focus")), 1)` : `(document.hasFocus = () => false, window.dispatchEvent(new Event("blur")), 1)`);
const maximize = (on) => `(async () => {
  const { storage } = await import("${rendererModule("src/features/projects/ui/storage.ts")}");
  const { writeSetting } = await import("${rendererModule("src/foundation/ui/storage/settings.ts")}");
  writeSetting(storage.settings.projectChatMaximized, ${on});
  return 1;
})()`;

export default {
  name: "chat-read-scroll",
  title: "スクロールで見たら既読になり、隠れている・見ていないなら未読のまま残る",
  async setup(ctx) {
    ctx.state.id = ctx.fixture.chats.unread;
    ctx.state.marks = {};
  },
  async act(ctx) {
    const { id, marks } = ctx.state;
    const alpha = ctx.fixture.projects.alpha;
    const other = ctx.fixture.chats.long;
    const go = (chat) => ctx.eval(`(location.hash = "#/projects/${alpha}/chats/${chat}", 1)`);
    const becomes = (state) => ctx.waitFor(`${STATE(id)} === "${state}"`, `一覧の印が ${state}`).then(() => state, () => ctx.eval(STATE(id)));
    const stays = () => ctx.eval(`new Promise((r) => setTimeout(() => r(${STATE(id)}), ${STAYS_MS}))`);
    const unseen = async () => {
      await ctx.api("POST", `/api/chats/${id}/unseen`);
      await ctx.waitFor(`${STATE(id)} === "unread"`, "一覧の印が未読");
    };
    const shown = () => ctx.waitFor(`${TIMELINE(id)}?.clientHeight > 0 && ${TIMELINE(id)}.querySelector("[id^='ev-']")`, "会話が出る");
    const wheel = async () => {
      const at = await ctx.eval(`(() => { const r = ${TIMELINE(id)}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await ctx.page.send("Input.dispatchMouseEvent", { type: "mouseWheel", ...at, deltaX: 0, deltaY: 60 });
    };

    // ツールパネルを開いておく（最大化で会話を隠すため）
    await ctx.openSide(alpha, "changes");
    await go(other);
    await unseen();
    await ctx.eval(focus(false));
    await go(id);
    await shown();
    marks.openedUnfocused = await stays();
    await wheel();
    marks.scrolledUnfocused = await becomes("read");
    await ctx.eval(focus(true));

    await go(other);
    await ctx.eval(maximize(true));
    await unseen();
    await go(id);
    await ctx.waitFor(`${TIMELINE(id)} && (${TIMELINE(id)}.clientWidth === 0 || ${TIMELINE(id)}.clientHeight === 0)`, "ツールパネルが会話を隠す");
    marks.openedCovered = await stays();
    await ctx.eval(maximize(false));
    marks.uncovered = await becomes("read");

    await unseen();
    marks.arrivedInView = await stays();
  },
  async expect({ state: { marks } }) {
    assert.deepEqual(marks, {
      openedUnfocused: "unread",
      scrolledUnfocused: "read",
      openedCovered: "unread",
      uncovered: "read",
      arrivedInView: "unread",
    });
  },
  async cleanup(ctx) {
    // 決まったデータではこのチャットは未読
    await ctx.api("POST", `/api/chats/${ctx.state.id}/unseen`).catch(() => {});
  },
};
