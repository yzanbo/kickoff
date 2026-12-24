// チャットのパネルで、表示中のタブを「右に分ける」→ ほかのタブを右クリックの「ペイン 2 へ移す」→ 右のペインを閉じると、
// ペインの数とタブの並びが期待どおり（閉じたペインのチャットは一覧のペインへ戻り、サイドバーと同じ並びに戻る）
import assert from "node:assert/strict";
import { splitRight, TAB_BARS, tabNamed } from "../chatPanelView.mjs";
import { MENU_HELPER } from "../sidebarView.mjs";

/** ペインごとのタブの名前を返す式（× の名前から。分けたペインのチャットの × は「一覧のペインに戻す」） */
const PANES = `${TAB_BARS}.map((bar) => [...bar.querySelectorAll("[role=tab]")].map((t) => t.querySelector(".panel-tab-close")?.getAttribute("aria-label")?.replace(/ (のタブを閉じる|を一覧のペインに戻す)$/, "") ?? "?"))`;
const LONG = "長いチャット（120 回）";
const MOVED = "固定したチャット";

export default {
  name: "pane-split",
  title: "チャットのタブを右に分け、別のペインへ移し、閉じると、ペインの数とタブの並びが期待どおり",
  async setup(ctx) {
    await ctx.open(`#/projects/${ctx.fixture.projects.alpha}/chats/${ctx.fixture.chats.long}`);
    ctx.state.initial = await ctx.waitFor(`${tabNamed(LONG)}?.getAttribute("aria-selected") === "true" && ${PANES}`, "長いチャットのタブが表示中になる");
  },
  async act(ctx) {
    await ctx.eval(splitRight(LONG));
    ctx.state.split = await ctx.waitFor(`${PANES}.length === 2 && ${PANES}`, "ペインが 2 つになる");
    // 一覧のペインのタブを右クリックし、「ペイン 2 へ移す」
    await ctx.eval(`(async () => { ${MENU_HELPER} (await menuItem(${tabNamed(MOVED)}, "ペイン 2 へ移す")).click(); return 1; })()`);
    ctx.state.moved = await ctx.waitFor(`${PANES}[1]?.length === 2 && ${PANES}`, "タブがペイン 2 へ移る");
    // 右のペインを閉じる
    await ctx.eval(`(${TAB_BARS}[1].querySelector("button[aria-label='ペインを閉じる']").click(), 1)`);
    ctx.state.closed = await ctx.waitFor(`${PANES}.length === 1 && ${PANES}`, "ペインが 1 つに戻る");
  },
  async expect({ state: { initial, split, moved, closed } }) {
    assert.equal(initial.length, 1, "初めはペイン 1 つ");
    const rest = initial[0].filter((n) => n !== LONG);
    assert.deepEqual(split, [rest, [LONG]], "右に分けると、表示中のタブが右のペインへ移る");
    assert.deepEqual(moved, [rest.filter((n) => n !== MOVED), [LONG, MOVED]], "ペイン 2 へ移すと、右のペインの最後に入る");
    assert.deepEqual(closed, initial, "右のペインを閉じると、チャットは一覧のペインへ戻り、初めと同じ並びになる");
  },
};
