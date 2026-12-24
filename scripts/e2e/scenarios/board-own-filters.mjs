// ボードの検索の語と作業場所の絞り込みは、ボードごとに別。alpha で探したまま beta のボードへ移っても、そこのカードは隠れず、alpha に戻ると探していたとおりのまま。
// 全プロジェクトのボードにも効かない（ボードの画面を離れるので、alpha の語はそこで消える。チャットを開いたときも同じ）
import assert from "node:assert/strict";
import { visible } from "../overlayView.mjs";

const SEARCH = visible("main .board-search input");
/** 作業場所の絞り込み（ワークツリーで動くチャットのあるボードにだけ出る。値は "all" がすべて・"" が本体） */
const PLACE = visible('select[aria-label="作業場所で絞り込み"]');
const CARDS = `[...document.querySelectorAll(".board-main .board-card[data-chat-id]")].map((c) => Number(c.dataset.chatId)).sort((a, b) => a - b)`;
const SEEN = `({ search: ${SEARCH}?.value ?? null, place: ${PLACE}?.value ?? null, cards: ${CARDS} })`;

const hasCard = (chatId) => `${CARDS}.includes(${chatId})`;

export default {
  name: "board-own-filters",
  title: "ボードの検索の語と作業場所の絞り込みは、ボードごとに別で、戻ると元のまま",
  async setup(ctx) {
    const { projects, chats } = ctx.fixture;
    await ctx.open(`#/projects/${projects.alpha}`);
    await ctx.waitFor(`${hasCard(chats.long)} && ${hasCard(chats.worktree)}`, "alpha のボードのカードが出る");
  },
  async act(ctx) {
    const { state } = ctx;
    const { projects, chats } = ctx.fixture;
    /** ボードを替え、shown のチャットのカードが出て、hidden のカード（前のボードにだけあるもの）が消えるまで待って、見えているものを返す */
    const go = async (hash, shown, hidden = []) => {
      await ctx.eval(`(location.hash = ${JSON.stringify(hash)}, 1)`);
      await ctx.waitFor([...shown.map(hasCard), ...hidden.map((id) => `!${hasCard(id)}`)].join(" && "), `${hash} のボードに替わる`);
      return ctx.eval(SEEN);
    };
    await ctx.click(SEARCH);
    await ctx.page.send("Input.insertText", { text: "長い" });
    await ctx.waitFor(`${CARDS}.join() === "${chats.long}"`, "探した名前のカードだけが残る");
    await ctx.eval(`(() => {
      const select = ${PLACE};
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "");
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return 1;
    })()`);
    await ctx.waitFor(`${PLACE}.classList.contains("filtered")`, "作業場所で絞り込まれる");
    state.alpha = await ctx.eval(SEEN);
    state.beta = await go(`#/projects/${projects.beta}`, [chats.cancelled], [chats.long]);
    state.back = await go(`#/projects/${projects.alpha}`, [chats.long], [chats.cancelled]);
    state.all = await go("#/", [chats.cancelled, chats.queued]);
  },
  async expect({ fixture, state }) {
    const { chats } = fixture;
    assert.deepEqual(state.alpha, { search: "長い", place: "", cards: [chats.long] }, "alpha で、名前と作業場所で絞り込む");
    assert.deepEqual({ search: state.beta.search, place: state.beta.place }, { search: "", place: null }, "beta のボードには、alpha の検索の語が効かない");
    assert.deepEqual(state.back, state.alpha, "alpha に戻ると、探していたとおりのまま");
    assert.deepEqual({ search: state.all.search, place: state.all.place }, { search: "", place: "all" }, "全プロジェクトのボードにも、alpha の検索の語と絞り込みが効かない");
    assert.ok(state.all.cards.includes(chats.worktree), "全プロジェクトのボードには、ワークツリーで動くチャットも出る");
  },
};
