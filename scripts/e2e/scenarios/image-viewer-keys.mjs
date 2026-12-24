// 大きく見ている画像のキーは、画像だけに効く。上に ⌘K を重ねている間は、← → が画像に効かない。Esc は 1 回に 1 つだけ閉じ、画像を開いた添付の一覧・会話の欄には届かない。
// 画像は、決まったデータにないので、送信待ちの 1 件目に 3 つ付ける（送信待ちは止めてあるので送らない。流し終えたら外す）
import assert from "node:assert/strict";
import { rendererModule } from "../../devtools/cdp.mjs";
import { DIALOGS, PALETTE_INPUT, settle } from "../overlayView.mjs";

const VIEWER = `document.querySelector("dialog.image-viewer:modal")`;
const COUNT = `document.querySelector(".image-viewer-count")?.textContent.trim()`;
const OPEN_QUEUE = `[...document.querySelectorAll(".queued-messages button")].find((b) => (b.getAttribute("aria-label") || b.title || "").startsWith("送信待ちの一覧を開く"))`;
const FIRST = `document.querySelector(".queued-messages .queued-row")`;
const FIRST_TEXT = `${FIRST}?.querySelector(".queued-text")?.textContent`;
/** 送信待ちの 1 件目の ID（行には出ないので、決まったデータ（seed.ts の queued）と同じ値を書く） */
const FIRST_ID = "fixture-queue-1";
const THUMB = `${FIRST}?.querySelector(".attach-peek-thumb")`;
/** 添付を並べて見る一覧（送信待ちの行のサムネイルから開く） */
const GRID = `document.querySelector(".attachment-grid-popover")`;

/** 色の違う画像を 3 つ作って送り込み、添付の形で返す式 */
const UPLOAD = `(async () => {
  const { uploadsApi } = await import(${JSON.stringify(rendererModule("src/features/attachments/ui/api/uploads.ts"))});
  const image = async (color) => {
    const canvas = new OffscreenCanvas(60, 40);
    const g = canvas.getContext("2d");
    g.fillStyle = color;
    g.fillRect(0, 0, 60, 40);
    return new File([await canvas.convertToBlob({ type: "image/png" })], color + ".png", { type: "image/png" });
  };
  const saved = [];
  for (const color of ["red", "blue", "green"]) saved.push(await uploadsApi.upload(await image(color)));
  return saved;
})()`;

/** 送信待ちの 1 件目の添付を替える（文はそのまま） */
const attach = (ctx, attachments) =>
  ctx.api("POST", `/api/chats/${ctx.fixture.chats.queued}/queue`, { commands: [{ op: "edit", id: FIRST_ID, text: ctx.state.text, attachments }] });

export default {
  name: "image-viewer-keys",
  title: "大きく見ている画像の ← → と Esc は画像だけに効き、上に重ねた ⌘K の間は画像に効かない",
  async setup(ctx) {
    const { projects, chats } = ctx.fixture;
    ctx.state.hash = `#/projects/${projects.alpha}/chats/${chats.queued}`;
    await ctx.open(ctx.state.hash);
    await ctx.waitFor(OPEN_QUEUE, "送信待ちの見出しが出る");
    await ctx.click(OPEN_QUEUE);
    ctx.state.text = await ctx.waitFor(FIRST_TEXT, "送信待ちの一覧が開く");
    await attach(ctx, await ctx.eval(UPLOAD));
    await ctx.waitFor(THUMB, "1 件目に画像が付く");
  },
  async act(ctx) {
    const { state } = ctx;
    await ctx.click(THUMB);
    await ctx.waitFor(`${GRID}?.querySelectorAll(".attachment-grid-item").length === 3`, "添付の一覧が出る");
    await ctx.click(`${GRID}.querySelector(".attachment-grid-item")`);
    await ctx.waitFor(`${COUNT} === "1 / 3"`, "画像を大きく見る");
    state.focusSelf = await ctx.eval(`document.activeElement === ${VIEWER}`);
    await ctx.press("ArrowRight");
    await ctx.waitFor(`${COUNT} === "2 / 3"`, "→ で次の画像になる");
    await ctx.press("k", { meta: true });
    await ctx.waitFor(`document.activeElement === ${PALETTE_INPUT}`, "画像の上に ⌘K が出る");
    await ctx.press("ArrowRight");
    await settle(ctx);
    state.underPalette = await ctx.eval(COUNT);
    await ctx.press("Escape");
    await ctx.waitFor(`!(${PALETTE_INPUT})`, "Esc で ⌘K が閉じる");
    await settle(ctx);
    state.afterPalette = await ctx.eval(COUNT);
    // 会話の中の検索は、画像を見ている間は開かない
    await ctx.press("f", { meta: true });
    await settle(ctx);
    state.find = await ctx.eval(`!!document.activeElement?.closest(".chat-find")`);
    await ctx.press("Escape");
    await ctx.waitFor(`${DIALOGS}.length === 0`, "Esc で画像が閉じる");
    await settle(ctx);
    state.grid = await ctx.eval(`!!${GRID}`);
    await ctx.press("Escape");
    await ctx.waitFor(`!${GRID}`, "次の Esc で添付の一覧が閉じる");
    await settle(ctx);
    state.left = await ctx.eval(`({ hash: location.hash, queue: !!${THUMB} })`);
  },
  async expect({ state }) {
    assert.equal(state.focusSelf, true, "開いた直後のピントは、画像のダイアログ自体にある（最初のボタンに枠を出さない）");
    assert.equal(state.underPalette, "2 / 3", "⌘K を重ねている間の → は、画像に効かない");
    assert.equal(state.afterPalette, "2 / 3", "⌘K を閉じた Esc で、画像は閉じない");
    assert.equal(state.find, false, "画像を見ている間の ⌘F で、後ろの会話の検索は開かない");
    assert.equal(state.grid, true, "画像を閉じた Esc で、画像を開いた添付の一覧は閉じない");
    assert.deepEqual(state.left, { hash: state.hash, queue: true }, "添付の一覧を閉じた Esc は、後ろの会話の欄に届かない（チャットも、開いた送信待ちもそのまま）");
  },
  async cleanup(ctx) {
    if (ctx.state.text) await attach(ctx, []);
  },
};
