import assert from "node:assert/strict";
import { test } from "vitest";
import type { Project } from "@shared/projects/types";
import { makeProject } from "@shared/projects/testing";
import {
  displayedShown,
  initialShown,
  listKeyOf,
  nextShownProject,
  runShownEvents,
  shownEvents,
  shownFor,
  type ShownEvent,
  type ShownSeen,
  type ShownState,
} from "./currentProjectModel";

// 並び: 共通 4（いつも先頭）・alpha 1・beta 2・delta 5。gamma 3 はしまったプロジェクト（チャットを移せない先）
const common = makeProject(4, { kind: "common" });
const alpha = makeProject(1);
const beta = makeProject(2);
const delta = makeProject(5);
const gamma = makeProject(3, { archived_at: "2026-11-01T00:00:00Z" });
const ALL = [common, alpha, beta, delta];

interface WinInput {
  list: readonly Project[];
  loaded: boolean;
  route: number | null;
}
interface Win extends WinInput {
  state: ShownState;
  seen: ShownSeen | null;
}

/**
 * ウィンドウの組（保存の値は共通）を useShownProject と同じ回し方で動かす: 入力を替えたら出来事にして当て、書いた値を保存の値にし、
 * どのウィンドウも出来事がなくなるまで回す（落ち着かなければ書き合い）。writes は書いた値の並び
 */
function windows(saved: number | null, ...inputs: WinInput[]) {
  let current = saved;
  const writes: number[] = [];
  const all: Win[] = inputs.map((w) => ({ ...w, state: initialShown(w.route), seen: null }));
  const settle = () => {
    for (let round = 0; round < 8; round++) {
      let quiet = true;
      for (const w of all) {
        const now: ShownSeen = { saved: current, listKey: listKeyOf(w.list), loaded: w.loaded, route: w.route };
        const events = shownEvents(w.seen, now);
        w.seen = now;
        if (events.length === 0) continue;
        quiet = false;
        const step = runShownEvents(w.state, events, { saved: current, list: w.list, loaded: w.loaded });
        w.state = step.state;
        if (step.write !== null) writes.push((current = step.write));
      }
      if (quiet) return;
    }
    throw new Error("書き合いが続く");
  };
  settle();
  return {
    set(change: Partial<WinInput>, at = 0) {
      Object.assign(all[at], change);
      settle();
    },
    /** 保存の値をほかから替える（消す・ほかのウィンドウで選び直す） */
    save(value: number | null) {
      current = value;
      settle();
    },
    /** ウィンドウを開く（別ウィンドウのサイドバー） */
    open(input: WinInput) {
      all.push({ ...input, state: initialShown(input.route), seen: null });
      settle();
    },
    pick(projectId: number, at = 0) {
      const w = all[at];
      const step = nextShownProject(w.state, { type: "picked", projectId }, { saved: current, list: w.list, loaded: w.loaded });
      w.state = step.state;
      if (step.write !== null) writes.push((current = step.write));
      settle();
    },
    shown: (at = 0) => displayedShown(all[at].state, { saved: current, list: all[at].list }),
    saved: () => current,
    writes: () => [...writes],
  };
}

const main = (list: readonly Project[], route: number | null = null, loaded = false): WinInput => ({ list, loaded, route });

test("shownFor: 並びにあればそれ、なければ利用者のプロジェクトの先頭（共通が先頭にいても選ばない）・共通・並びの先頭（しまったものでも）・null", () => {
  assert.equal(shownFor(2, [common, alpha, beta]), 2);
  assert.equal(shownFor(9, [common, alpha, beta]), 1);
  assert.equal(shownFor(null, [common, alpha]), 1);
  assert.equal(shownFor(null, [common]), 4);
  assert.equal(shownFor(1, [gamma]), 3);
  assert.equal(shownFor(1, []), null);
});

test("届く前は書かず、届いた時の最初の出すものは保存の値と違えば書く（保存がない・届く前と後で先頭が同じでも）", () => {
  const w = windows(null, main([common, alpha, beta]));
  assert.equal(w.shown(), 1);
  assert.deepEqual(w.writes(), []);
  w.set({ loaded: true });
  assert.deepEqual([w.shown(), w.writes()], [1, [1]]);
  // 初めての起動でグループを絞っている
  const tagged = windows(null, main([common, beta]));
  tagged.set({ loaded: true });
  assert.deepEqual([tagged.shown(), tagged.writes()], [2, [2]]);
  // 利用者のプロジェクトがなければ共通
  const onlyCommon = windows(null, main([common], null, true));
  assert.deepEqual([onlyCommon.shown(), onlyCommon.writes()], [4, [4]]);
});

test("保存の値が隠れたら（グループ・要対応だけ・検索・しまったものを隠す・消した）、出している並びの先頭を書き、絞りを外してもそのまま", () => {
  const w = windows(2, main(ALL, null, true));
  assert.deepEqual([w.shown(), w.writes()], [2, []]);
  w.set({ list: [common, alpha, delta] });
  assert.deepEqual([w.shown(), w.writes()], [1, [1]]);
  w.set({ list: ALL });
  assert.deepEqual([w.shown(), w.writes()], [1, [1]]);
  // 隠れている間に並びの先頭が替わっても移らない（出していたもののまま）
  w.set({ list: [common, delta, alpha] });
  assert.deepEqual([w.shown(), w.writes()], [1, [1]]);
  // 自分で選んだしまったプロジェクトは書き、しまったものを隠したら先頭へ
  const archived = windows(1, main([...ALL, gamma], null, true));
  archived.pick(3);
  archived.set({ list: ALL });
  assert.deepEqual([archived.shown(), archived.writes()], [1, [3, 1]]);
});

test("保存の値を消したら、出している先頭を書く（⌘N の作成先をサイドバーにそろえる）", () => {
  const w = windows(2, main(ALL, null, true));
  w.save(null);
  assert.deepEqual([w.shown(), w.saved()], [1, 1]);
  const first = windows(1, main(ALL, null, true));
  first.save(null);
  assert.deepEqual([first.shown(), first.saved()], [1, 1]);
});

test("縦並び × 全体の検索 × しまったものを出すで、しまったプロジェクトだけが合うと、それを出すが書かない（候補 6）", () => {
  const w = windows(1, main(ALL, null, true));
  w.set({ list: [gamma] });
  assert.deepEqual([w.shown(), w.writes()], [3, []]);
  w.set({ list: [...ALL, gamma] });
  assert.equal(w.shown(), 1);
});

test("開いた画面のプロジェクト: 出せればそれを書き、隠れていれば先頭を書く（出していたものが先頭と同じなら書かない）。出せないものは覚えておかない", () => {
  const w = windows(2, main([common, alpha, beta], 2, true));
  w.set({ route: 5 });
  assert.deepEqual([w.shown(), w.writes()], [1, [1]]);
  // 先頭を出しているときに隠れた画面（グループで隠した beta の画面）を開いても書かず、絞りを外しても beta へ戻らない
  w.set({ list: [common, alpha], route: 2 });
  assert.deepEqual([w.shown(), w.writes()], [1, [1]]);
  w.set({ list: [common, alpha, beta] });
  assert.deepEqual([w.shown(), w.saved()], [1, 1]);
  // プロジェクトのない画面へ移っても変えない
  w.set({ route: null });
  assert.deepEqual([w.shown(), w.saved()], [1, 1]);
});

test("起動したとき: 開いた画面のプロジェクトを届く前から出し（途中の並びで出せなければその先頭）、届いた時に 1 回だけ当てて書く", () => {
  const w = windows(1, main([common, alpha, beta], 2));
  assert.deepEqual([w.shown(), w.writes()], [2, []]);
  w.set({ loaded: true });
  assert.deepEqual([w.shown(), w.writes()], [2, [2]]);
  // 一覧があとから届く（届く前は空）・最近動いた順でチャットがあとから届き、並びが替わる（開いた画面のプロジェクトが隠れている）
  const late = windows(2, main([], 5));
  assert.equal(late.shown(), null);
  late.set({ list: [common, beta, alpha] });
  assert.deepEqual([late.shown(), late.writes()], [2, []]);
  late.set({ list: [common, alpha, beta], loaded: true });
  assert.deepEqual([late.shown(), late.writes()], [1, [1]]);
  // 保存の値が隠れていて、開いた画面のプロジェクトがある
  const hidden = windows(5, main([common, alpha, beta], 2, true));
  assert.deepEqual([hidden.shown(), hidden.writes()], [2, [2]]);
});

test("届く前に起きたこと: 画面が X → Y なら Y を、X → 全プロジェクトの画面なら X を当て、このウィンドウで選んだ・保存の値が替わったら捨てる", () => {
  const xy = windows(1, main(ALL, 2));
  xy.set({ route: 5 });
  xy.set({ loaded: true });
  assert.deepEqual([xy.shown(), xy.writes()], [5, [5]]);
  const toAll = windows(1, main(ALL, 2));
  toAll.set({ route: null });
  toAll.set({ loaded: true });
  assert.deepEqual([toAll.shown(), toAll.writes()], [2, [2]]);
  // いま出しているものを選び直す（届く前でも書く）
  const picked = windows(1, main(ALL, 2));
  picked.pick(2);
  picked.set({ loaded: true });
  assert.deepEqual([picked.shown(), picked.writes()], [2, [2]]);
  // 当てていない値を持つ前に保存の値が替わったら、届いた時に当てる
  const before = windows(1, main(ALL));
  before.save(5);
  before.set({ route: 2 });
  before.set({ loaded: true });
  assert.deepEqual([before.shown(), before.saved()], [2, 2]);
});

test("別ウィンドウ: 並びの元が届く前にメインのウィンドウで画面を開かずに選び直すと（縦並びの ⌃数字）、別ウィンドウは開いた画面を当てない", () => {
  const w = windows(1, main(ALL, 1, true), main([], null));
  // 別ウィンドウに画面の写し（alpha の画面）が届く。メインのウィンドウで beta を選ぶ
  w.set({ route: 1 }, 1);
  w.pick(2, 0);
  w.set({ list: ALL, loaded: true }, 1);
  assert.deepEqual([w.shown(0), w.shown(1), w.saved()], [2, 2, 2]);
  // 画面の写しがあとから届くと、それを当てる（メインのウィンドウで画面を開かずに選び直していても。いまと同じ）
  const late = windows(1, main(ALL, 5, true));
  late.pick(2);
  late.open(main(ALL, null, true));
  assert.deepEqual([late.shown(1), late.saved()], [2, 2]);
  late.set({ route: 5 }, 1);
  assert.deepEqual([late.shown(0), late.shown(1), late.saved()], [5, 5, 5]);
});

test("2 つのウィンドウで出せるものが違う（メインのウィンドウの検索で隠れる）と、出すものが替わったほうが書き、書き合いは続かない", () => {
  const w = windows(2, main(ALL, 2, true), main(ALL, null, true));
  // メインのウィンドウの検索で beta が隠れる → alpha を書き、別ウィンドウも alpha
  w.set({ list: [common, alpha] }, 0);
  assert.deepEqual([w.shown(0), w.shown(1), w.saved()], [1, 1, 1]);
  // メインのウィンドウで検索中に、別ウィンドウで delta を選ぶ（メインのウィンドウでは出せず、出すものは alpha のまま。書かない）
  w.pick(5, 1);
  assert.deepEqual([w.shown(0), w.shown(1), w.saved()], [1, 5, 5]);
  // 検索で出せず、出すものが替わるときは書く（選び直しは消える。いまと同じ）
  const v = windows(5, main([common, beta, delta], 5, true), main(ALL, null, true));
  v.pick(1, 1);
  assert.deepEqual([v.shown(0), v.shown(1), v.saved()], [2, 2, 2]);
});

test("要対応だけ × プロジェクト別: 保存の値のプロジェクトに要対応がなく、下書きのあるプロジェクトが届く前から先頭なら、届いた時に書く", () => {
  const w = windows(1, main([beta]));
  assert.deepEqual([w.shown(), w.writes()], [2, []]);
  w.set({ list: [beta, delta] });
  w.set({ loaded: true });
  assert.deepEqual([w.shown(), w.writes()], [2, [2]]);
});

/** 出来事の並びで入れ替える入力の操作 */
type Op = { list: readonly Project[] } | { loaded: boolean } | { route: number | null } | { save: number | null } | { pick: true };
const LISTS: (readonly Project[])[] = [[common, alpha, beta], [common, alpha], [beta], [gamma], [], [common], [gamma, beta]];
const OPS: Op[] = [
  ...LISTS.map((list) => ({ list })),
  { loaded: true },
  { loaded: false },
  ...[null, 1, 2, 3, 5].map((route) => ({ route })),
  ...[null, 1, 2].map((save) => ({ save })),
  { pick: true },
];

test("不変条件 D1〜D4: 3 つまでの操作のすべての並びで、届いたあとは並びの中か null を出し、書く値は出すもので、届く前は選んだとき以外書かず、書いたあとは書かない", () => {
  let count = 0;
  for (const saved of [null, 2])
    for (const route of [null, 5])
      for (const a of OPS)
        for (const b of OPS)
          for (const c of OPS) {
            let input = { saved, list: LISTS[0], loaded: false, route };
            let state = initialShown(route);
            let seen: ShownSeen | null = null;
            for (const op of [a, b, c]) {
              let events: ShownEvent[];
              if ("pick" in op) {
                const first = input.list[0];
                if (!first) continue;
                events = [{ type: "picked", projectId: first.id }];
              } else {
                if ("save" in op) input = { ...input, saved: op.save };
                else input = { ...input, ...op };
                const now: ShownSeen = { saved: input.saved, listKey: listKeyOf(input.list), loaded: input.loaded, route: input.route };
                events = shownEvents(seen, now);
                seen = now;
              }
              const arrived = events.some((e) => e.type === "loaded");
              let one = { state, write: null as number | null };
              let saved1 = input.saved;
              for (const event of events) {
                const loaded = event.type === "loaded" || (!arrived && input.loaded);
                const step = nextShownProject(one.state, event, { saved: saved1, list: input.list, loaded });
                const ids = input.list.map((p) => p.id);
                if (loaded && event.type !== "routeChanged") assert.ok(step.state.shown === null ? ids.length === 0 : ids.includes(step.state.shown), "D1");
                if (step.write !== null) {
                  assert.equal(step.write, step.state.shown, "D2 書く値は出すもの");
                  assert.notEqual(step.write, saved1, "D2 保存の値と違うときだけ");
                  assert.ok(loaded || event.type === "picked", "D3");
                  assert.equal(nextShownProject(step.state, event, { saved: step.write, list: input.list, loaded }).write, null, "D4");
                  saved1 = step.write;
                }
                one = { state: step.state, write: step.write ?? one.write };
              }
              // 出来事を順に当てる関数も同じ結果
              const batch = runShownEvents(state, events, input);
              assert.deepEqual(batch, one);
              state = one.state;
              if (one.write !== null) input = { ...input, saved: one.write };
              count++;
            }
          }
  assert.ok(count > 10_000);
});
