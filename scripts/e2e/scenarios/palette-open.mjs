// ⌘K でコマンドパレットが開き、チャットの名前で探して Enter で開く（ハッシュがそのチャットに変わる）
import assert from "node:assert/strict";
import { findInPalette, PALETTE_INPUT } from "../overlayView.mjs";

export default {
  name: "palette-open",
  title: "⌘K でコマンドパレットが開き、チャットの名前で探して Enter で開く",
  async setup(ctx) {
    await ctx.open(`#/projects/${ctx.fixture.projects.alpha}`);
  },
  async act(ctx) {
    ctx.state.selected = await findInPalette(ctx, "長いチャット", "長いチャット（120 回）");
    await ctx.press("Enter");
    const expected = `#/projects/${ctx.fixture.projects.alpha}/chats/${ctx.fixture.chats.long}`;
    ctx.state.hash = await ctx.waitFor(`location.hash === ${JSON.stringify(expected)} && location.hash`, "Enter でチャットが開く");
    ctx.state.closed = await ctx.waitFor(`!(${PALETTE_INPUT})`, "コマンドパレットが閉じる");
  },
  async expect({ state, fixture }) {
    assert.match(state.selected, /長いチャット（120 回）/, "⌘K の探す欄に打つと、探したチャットが選ばれる");
    assert.equal(state.hash, `#/projects/${fixture.projects.alpha}/chats/${fixture.chats.long}`, "Enter で探したチャットが開く");
    assert.equal(state.closed, true, "開いたらコマンドパレットが閉じる");
  },
};
