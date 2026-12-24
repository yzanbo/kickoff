import assert from "node:assert/strict";
import { test } from "vitest";
import type { BucketHead } from "@/features/chatList/ui";
import { clusterTabs, orderLikeSidebar } from "./tabClusters";
import { tabPlacement } from "./tabPlacement";

/** チャットのタブ c<ID> のチャットの ID（ほかのタブ = 新しいチャット n・ブラウザ w は null） */
const chatIdOf = (key: string) => (key.startsWith("c") ? Number(key.slice(1)) : null);

interface StripInput {
  /** ペインの並び */
  pane: string[];
  /** サイドバーの並び。並べ替えられる範囲ごとの、チャットの ID */
  sidebar: Record<string, number[]>;
  /** タブのまとまり（省けば、まとめない） */
  groups?: Record<string, string[]>;
  /** 一覧のペインか（既定は true。分けたほかのペインは、チャットのタブもペインの並びのまま） */
  home?: boolean;
}

/** タブの列 1 つに、タブを落とす。over を省くと枠の外 */
function stripOf({ pane, sidebar, groups, home = true }: StripInput) {
  const scope = new Map(Object.entries(sidebar).flatMap(([key, ids]) => ids.map((id): [number, string] => [id, key])));
  const rank = new Map([...scope.keys()].map((id, i) => [id, i]));
  const head = (key: string): BucketHead => ({ key: Object.keys(groups ?? {}).find((g) => groups?.[g].includes(key)) ?? "other", kind: "worktree", label: key });
  const displayOf = (tabs: string[]) => {
    const known = home ? orderLikeSidebar(tabs, chatIdOf, rank) : tabs;
    return groups ? clusterTabs(known, head).flatMap((c) => c.tabs) : known;
  };
  const display = displayOf(pane);
  return {
    display,
    drop: (key: string, index: number, { after = false, over = null }: { after?: boolean; over?: string | null } = {}) =>
      tabPlacement(key, { index, after }, over, {
        paneTabs: pane,
        display,
        displayOf,
        groupOf: (k) => (groups ? head(k).key : null),
        linkedChatOf: (k) => (home ? chatIdOf(k) : null),
        scope,
      }),
  };
}

const manual = (moved: number, side: "before" | "after", target: number) => ({ by: "manual", moved, target, side });
const PANE = { by: "pane" };

test("一覧のペインのチャットのタブ: 隣のチャットの前後へ手動の並びで動かす。自分のいる所（すぐ前・すぐ後ろ）は、何も変わらないので線を出さない", () => {
  const { drop } = stripOf({ pane: ["c1", "c2", "c3"], sidebar: { all: [1, 2, 3] } });
  assert.deepEqual(drop("c1", 2), manual(1, "before", 3));
  assert.deepEqual(drop("c1", 3), manual(1, "after", 3));
  assert.deepEqual(drop("c3", 0), manual(3, "before", 1));
  assert.equal(drop("c1", 0), null);
  assert.equal(drop("c1", 1), null);
  assert.equal(drop("c3", 2), null);
  assert.equal(drop("c3", 3), null);
});

test("ほかのまとまりの枠へ落としたら、並びは変えない（サイドバーの並び順を「手動」にしない・ペインの並びも変えない）", () => {
  const groups = { g1: ["c1", "c2"], g2: ["c3", "n"] };
  const { display, drop } = stripOf({ pane: ["c1", "c2", "c3", "n"], sidebar: { g1: [1, 2], g2: [3] }, groups });
  assert.deepEqual(display, ["c1", "c2", "c3", "n"]);
  // g2 のチップの上: 線の位置の左のタブ（c2）は、c1 と同じ範囲
  assert.equal(drop("c1", 2, { over: "g2" }), null);
  assert.equal(drop("c1", 3, { over: "g2" }), null);
  // 新しいチャットのタブも、作成先のグループだけを変える
  assert.equal(drop("n", 0, { over: "g1" }), null);
  // サイドバーが分けていない（どのチャットも同じ範囲）ときも同じ
  const flat = stripOf({ pane: ["c1", "c2", "c3", "n"], sidebar: { all: [1, 2, 3] }, groups });
  assert.equal(flat.drop("c1", 3, { over: "g2" }), null);
  // タブのないまとまり（チップだけ）の枠
  assert.equal(drop("c1", 2, { over: "g3" }), null);
});

test("自分のまとまりの中では並べ替える。枠の外は、線の付くタブのまとまりとみなす", () => {
  const { drop } = stripOf({ pane: ["c1", "c2", "c3", "c4"], sidebar: { g1: [1, 2], g2: [3, 4] }, groups: { g1: ["c1", "c2"], g2: ["c3", "c4"] } });
  assert.deepEqual(drop("c1", 2, { after: true, over: "g1" }), manual(1, "after", 2));
  assert.deepEqual(drop("c4", 2, { over: "g2" }), manual(4, "before", 3));
  // 枠と枠の間（線は c2 の後ろに付く）
  assert.deepEqual(drop("c1", 2, { after: true }), manual(1, "after", 2));
  assert.equal(drop("c4", 2, { after: true }), null);
  // タブの後ろの空いた所（線は最後の c4 の後ろに付く）
  assert.deepEqual(drop("c3", 4), manual(3, "after", 4));
  assert.equal(drop("c1", 4), null);
});

test("自分のまとまりの中でも、並べ替えられる範囲の違うチャット（固定など）の隣へは動かさない。隣のまとまりのチャットとも並べ替えない", () => {
  const pinned = stripOf({ pane: ["c1", "c2", "c3"], sidebar: { "g1/pinned": [1], g1: [2, 3] }, groups: { g1: ["c1", "c2", "c3"] } });
  assert.equal(pinned.drop("c3", 0, { over: "g1" }), null);
  assert.deepEqual(pinned.drop("c3", 1, { over: "g1" }), manual(3, "before", 2));
  // サイドバーでは同じ範囲でも、タブの列のまとまりが違えば並べ替えない（線は n の後ろ）
  const other = stripOf({ pane: ["c1", "n", "c2"], sidebar: { all: [1, 2] }, groups: { w1: ["c1", "n"], w2: ["c2"] } });
  assert.deepEqual(other.drop("c1", 2, { after: true, over: "w1" }), PANE);
});

test("チャットでないタブの隣: ペインの並びを変えるとその位置に入るときだけ動かす（入らなければ線を出さない）", () => {
  const { drop } = stripOf({ pane: ["c1", "c2", "n"], sidebar: { all: [1, 2] } });
  assert.deepEqual(drop("c2", 3), PANE);
  // c1 を後ろへ送っても、チャットの位置にはサイドバーの順に入るので、n の後ろに出るのは c2
  assert.equal(drop("c1", 3), null);
  // サイドバーの並びにないチャット（自分で開いたアーカイブ済みなど）どうしは、ペインの並びで動く
  const extra = stripOf({ pane: ["c1", "c8", "c9"], sidebar: { all: [1] } });
  assert.deepEqual(extra.drop("c9", 1), PANE);
  assert.equal(extra.drop("c8", 0), null);
});

test("この列に見えないチャット（タブを消した 9）との順だけが変わる所では、サイドバーの並びを変えない", () => {
  const { drop } = stripOf({ pane: ["c1", "n", "c2"], sidebar: { all: [1, 9, 2] } });
  assert.deepEqual(drop("c1", 2), PANE);
});

test("ペインの並びのままのタブ（新しいチャット・分けたほかのペインのチャット）は、自分のまとまりの中だけでペインの並びを変える", () => {
  const groups = { g1: ["c1", "n"], g2: ["c2", "c3"] };
  const home = stripOf({ pane: ["c1", "n", "c2", "c3"], sidebar: { g1: [1], g2: [2, 3] }, groups });
  assert.deepEqual(home.drop("n", 0, { over: "g1" }), PANE);
  const split = stripOf({ pane: ["c1", "n", "c2", "c3"], sidebar: { g1: [1], g2: [2, 3] }, groups, home: false });
  assert.deepEqual(split.drop("c3", 2, { over: "g2" }), PANE);
  assert.equal(split.drop("c3", 0, { over: "g1" }), null);
});

test("ほかのペインから来たタブは、どのまとまりの枠でも、このペインの落とした位置へ移す", () => {
  const { drop } = stripOf({ pane: ["c1"], sidebar: { g1: [1, 2] }, groups: { g1: ["c1"], g2: ["c2"] } });
  assert.deepEqual(drop("c2", 1, { over: "g1" }), PANE);
  assert.deepEqual(stripOf({ pane: [], sidebar: {} }).drop("c2", 0), PANE);
});
