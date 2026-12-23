// ボードで ⌘ ＋クリックの起点から Shift ＋クリックした範囲は、画面の並び（描いているカード・行の上からの順。閉じたレーン・アーカイブ済みの中は入らない）の
// 起点から押した所まで。形: 閉じたレーンをまたぐ（ボード・リスト）・アーカイブ済みを開いて、その中をまたぐ・閉じたままで、その前後をまたぐ・リストのいちばん下のアーカイブ済みの中まで
import assert from "node:assert/strict";

/** どの形にも共通の見え方（並び順は既定と同じ。形ごとに表示・レーン・列・アーカイブの絞り込みを重ねる） */
const LAYOUT = { sort: { key: "active", dir: "desc" } };

/**
 * 形（layout: プロジェクトのボードの見え方・closeLane: 閉じるレーンの位置（グループのレーンは 調べもの・直しもの・No Chat Group の順）・openArchived: アーカイブ済みの開閉を開く・
 * from / to: 起点と押す所（first = 描いた並びの先頭・last = 最後・lastArchived = 最後のアーカイブ済み）・passes: 範囲の中にあるはずのもの・skips: 範囲に入らないはずのもの）
 */
const FORMS = [
  { name: "ボードで、閉じたレーンをまたぐ", layout: { view: "board", lanes: "group", columns: "state", archive: "active" }, closeLane: 1, from: "first", to: "last", skips: "closedLane" },
  { name: "リストで、閉じたレーンをまたぐ", layout: { view: "list", lanes: "group", columns: "state", archive: "active" }, closeLane: 1, from: "first", to: "last", skips: "closedLane" },
  { name: "ボードで、開いたアーカイブ済みをまたぐ", layout: { view: "board", lanes: "none", columns: "state", archive: "all" }, openArchived: true, from: "first", to: "last", passes: "archived" },
  { name: "ボードで、閉じたアーカイブ済みの前後をまたぐ", layout: { view: "board", lanes: "none", columns: "state", archive: "all" }, from: "first", to: "last", skips: "archived" },
  { name: "リストで、いちばん下のアーカイブ済みの中まで", layout: { view: "list", lanes: "none", columns: "state", archive: "all" }, openArchived: true, from: "first", to: "lastArchived", passes: "archived" },
];

/** 画面の中の補助（cards: 描いた並び（範囲の選択と同じく、閉じた中と inert を除く）・selected: 選んだカード） */
const HELPERS = `
  const cards = () => [...document.querySelectorAll(".board-main [data-chat-id]")].filter((el) => !el.closest("[inert]") && !el.closest(".collapse:not(.open)"));
  const idsOf = (els) => els.map((el) => Number(el.dataset.chatId));
  const selected = () => [...new Set(idsOf([...document.querySelectorAll(".board-main .multi-selected[data-chat-id]")]))].sort((a, b) => a - b);
  const click = (el, mods = {}) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...mods }));
  const frame = () => new Promise((r) => { requestAnimationFrame(r); setTimeout(r, 50); });
  const settle = async () => { let n = -1; for (let i = 0; i < 40; i++) { await frame(); const m = cards().length; if (m === n && m > 0) return; n = m; } };
`;

export default {
  name: "board-range",
  title: "ボードで Shift ＋クリックした範囲は、描いている並びの起点から押した所まで（閉じたレーン・閉じたアーカイブ済みは入らない）",
  async setup() {},
  async act(ctx) {
    const { projects, chats } = ctx.fixture;
    const archived = [chats.archived, chats.archivedParent];
    ctx.state.results = [];
    for (const form of FORMS) {
      const layout = JSON.stringify({ ...LAYOUT, ...form.layout });
      await ctx.open(`#/projects/${projects.alpha}`, { "kickoff:board:layout-project": layout });
      await ctx.waitFor(`document.querySelectorAll(".board-main [data-chat-id]").length > 0`, "ボードのカードが出る");
      const result = await ctx.eval(`(async () => {
        ${HELPERS}
        await settle();
        let closedLane = [];
        const lane = document.querySelectorAll(".board-main .board-lane")[${form.closeLane ?? -1}];
        if (lane) {
          // 閉じる前に、そのレーンのカードを読んでおき（閉じると描かない）、見出しの開閉のボタン（レーンの中で最初のもの）で閉じる
          closedLane = idsOf([...lane.querySelectorAll("[data-chat-id]")]);
          click(lane.querySelector(".fold-toggle"));
          const t0 = performance.now();
          while (closedLane.some((id) => cards().some((el) => Number(el.dataset.chatId) === id)) && performance.now() - t0 < 5000) await frame();
        }
        if (${form.openArchived ? "true" : "false"}) {
          for (const t of document.querySelectorAll(".board-main .fold-toggle[aria-expanded=false]")) t.click();
          const t0 = performance.now();
          while (!cards().some((el) => ${JSON.stringify(archived)}.includes(Number(el.dataset.chatId))) && performance.now() - t0 < 5000) await frame();
        }
        await settle();
        const order = cards();
        const pickAt = (where) => where === "first" ? order[0] : where === "last" ? order[order.length - 1] : [...order].reverse().find((el) => ${JSON.stringify(archived)}.includes(Number(el.dataset.chatId)));
        const from = pickAt(${JSON.stringify(form.from)}), to = pickAt(${JSON.stringify(form.to)});
        click(from, { metaKey: true });
        await frame();
        click(to, { shiftKey: true });
        await frame(); await frame();
        const a = order.indexOf(from), b = order.indexOf(to);
        const expected = [...new Set(idsOf(order.slice(Math.min(a, b), Math.max(a, b) + 1)))].sort((x, y) => x - y);
        return { order: idsOf(order), closedLane, expected, selected: selected(), hash: location.hash };
      })()`);
      ctx.state.results.push({ ...form, archived, ...result });
    }
  },
  async expect({ state: { results } }) {
    for (const { name, order, closedLane, expected, selected, passes, skips, archived, hash } of results) {
      assert.ok(expected.length >= 2, `${name}: 範囲に 2 つ以上のカードがある（並び: ${order.join(" ")}）`);
      assert.deepEqual(selected, expected, `${name}: 選んだものが、描いている並びの起点から押した所まで`);
      assert.ok(!hash.includes("/chats/"), `${name}: ⌘ / Shift ＋クリックではチャットを開かない`);
      if (skips === "closedLane") {
        assert.ok(closedLane.length > 0, `${name}: 閉じたレーンにカードがある`);
        assert.deepEqual(selected.filter((id) => closedLane.includes(id)), [], `${name}: 閉じたレーンのカードは範囲に入らない`);
      }
      if (skips === "archived") assert.deepEqual(selected.filter((id) => archived.includes(id)), [], `${name}: 閉じたアーカイブ済みのカードは範囲に入らない`);
      if (passes === "archived") assert.deepEqual(archived.filter((id) => !selected.includes(id)), [], `${name}: 開いたアーカイブ済みのカードも範囲に入る`);
    }
  },
};
