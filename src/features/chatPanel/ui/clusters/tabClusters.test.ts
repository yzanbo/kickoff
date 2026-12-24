import assert from "node:assert/strict";
import { test } from "vitest";
import type { ChatTask } from "@shared/chat/chatTask";
import { approvalIndex } from "@shared/chat/stateCounts";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { TEST_TIME } from "@shared/foundation/testing/data";
import { makeGroup } from "@shared/groups/testing";
import { browserTab, chatTab, newChatTab, terminalTab, type PanelTab } from "@/features/panel/ui";
import { chatCluster, OTHER_CLUSTER, clusterInitial, tabClusterOf, type ClusterResolver, clusterTabs, groupSeeds, moveClusterGroup, orderLikeSidebar, paneIndexOf, pinnedTabsFirst, shownClusters, visibleClusterTabs } from "./tabClusters";
import { bucketChats, CHAT_GROUPINGS, CHAT_ORDERS, chatListOptions, draftHead, type BucketHead } from "@/features/chatList/ui";

const group = (id: number, position: number, hue = 0) => makeGroup(id, { position, hue });
const head = (key: string, kind: BucketHead["kind"], extra: Partial<BucketHead> = {}): BucketHead => ({ key, kind, label: key, projectId: 1, ...extra });

test("タブのまとめ方: 同じ並びのまとまり（作業場所）は初めて出てくる順、その他はいちばん後ろ。まとまりの中はペインの並びのまま", () => {
  const heads: Record<string, BucketHead> = { a: head("p1/w:x", "worktree"), b: OTHER_CLUSTER, c: head("p1/w:y", "worktree"), d: head("p1/w:x", "worktree"), e: head("p1/w:y", "worktree") };
  const clusters = clusterTabs(["a", "b", "c", "d", "e"], (k) => heads[k]);
  assert.deepEqual(
    clusters.map((c) => [c.key, c.tabs]),
    [
      ["p1/w:x", ["a", "d"]],
      ["p1/w:y", ["c", "e"]],
      ["other", ["b"]],
    ],
  );
  assert.deepEqual(clusterTabs([], () => OTHER_CLUSTER), []);
});

test("タブのまとめ方: グループはサイドバーの並びで、seeds（自分で作ったグループ）はタブがなくてもチップだけ出す。グループなしはグループのあと", () => {
  const g1 = head("p1/g1", "group", { group: group(1, 2) });
  const g2 = head("p1/g2", "group", { group: group(2, 1) });
  const g3 = head("p1/g3", "group", { group: group(3, 3) });
  const heads: Record<string, BucketHead> = { a: g2, b: head("p1/ungrouped", "ungrouped"), c: g1 };
  const clusters = clusterTabs(["a", "b", "c"], (k) => heads[k], [g1, g3, g2]);
  assert.deepEqual(
    clusters.map((c) => [c.key, c.tabs]),
    [
      ["p1/g2", ["a"]],
      ["p1/g1", ["c"]],
      ["p1/g3", []],
      ["p1/ungrouped", ["b"]],
    ],
  );
});

test("グループなしのチップ: すべてのチャットがグループに入っていても、チャット・新しいチャットのタブをドラッグしている間は、そのタブのプロジェクトのものだけを出す", () => {
  const groups: Record<number, ReturnType<typeof makeGroup>[]> = { 1: [group(1, 1), group(2, 2)], 2: [group(3, 1)] };
  const ctx = { pending: approvalIndex([]), groupsOf: (projectId: number) => groups[projectId] ?? [] };
  const heads: Record<string, BucketHead> = {
    c1: chatCluster(makeChat(1, { group_id: 1 }), "group", ctx),
    archived: chatCluster(makeChat(2, { group_id: 2, archived_at: TEST_TIME }), "group", ctx),
    draft: draftHead({ projectId: 2, group: 3 }, "group", ctx)!,
    web: OTHER_CLUSTER,
  };
  // dragging をドラッグしている間（null はしていない間）の、チップの並び。free はほかに開いているタブ
  const chips = (dragging: string | null, free: Record<string, BucketHead> = {}) => {
    const all = { ...heads, ...free };
    return clusterTabs(Object.keys(all), (k) => all[k], groupSeeds([1, 2], ctx, dragging === null ? null : all[dragging]), [1, 2]).map((c) => c.key);
  };
  const usual = ["p1/g1", "p1/g2", "p2/g3", "p1/archived", "other"];
  assert.deepEqual(chips(null), usual);
  assert.deepEqual(chips("c1"), ["p1/g1", "p1/g2", "p1/ungrouped", "p2/g3", "p1/archived", "other"]);
  assert.deepEqual(chips("archived"), chips("c1"));
  assert.deepEqual(chips("draft"), ["p1/g1", "p1/g2", "p2/g3", "p2/ungrouped", "p1/archived", "other"]);
  // グループに入らないタブ（ブラウザなど）では出さない
  assert.deepEqual(chips("web"), usual);
  // グループなしのタブがもうあれば、足さない
  assert.deepEqual(chips("c1", { c9: chatCluster(makeChat(9), "group", ctx) }), chips("c1"));
});

test("タブのまとめ方: アーカイブ済みはほかのまとまりのあと・その他の前。プロジェクトは渡した順", () => {
  const heads: Record<string, BucketHead> = {
    a: head("p1/archived", "archived"),
    b: OTHER_CLUSTER,
    c: head("p1/w:main", "worktree"),
    d: head("p2/w:main", "worktree", { projectId: 2 }),
  };
  const clusters = clusterTabs(["a", "b", "c", "d"], (k) => heads[k], [], [2, 1]);
  assert.deepEqual(
    clusters.map((c) => c.key),
    ["p2/w:main", "p1/w:main", "p1/archived", "other"],
  );
});

test("チャットの入るまとまり: サイドバーのどのまとめ方・並び順でも、サイドバーと同じまとまり（固定したチャットも）。アーカイブ済みだけは後ろの「アーカイブ済み」に抜き出す", () => {
  const groups = [makeGroup(1), makeGroup(2)];
  const ctx = { pending: approvalIndex([]), groupsOf: () => groups };
  const task: ChatTask = { number: 63, name: "タスク", state: "implementing", state_changed_at: TEST_TIME, link: "direct" };
  const chats = [
    makeChat(1, { group_id: 1 }),
    makeChat(2, { group_id: 1, pinned: true }),
    makeChat(3, { pinned: true }),
    makeChat(4, { worktree_path: "/repo-wt/x", branch: "x" }),
    makeChat(5, { worktree_path: "/repo-wt/x", branch: "x", pinned: true, group_id: 2 }),
    makeChat(6, { task }),
    makeChat(7, { task, pinned: true, status: "running" }),
  ];
  const archived = makeChat(9, { group_id: 1, pinned: true, archived_at: TEST_TIME });
  for (const by of CHAT_GROUPINGS)
    for (const order of CHAT_ORDERS) {
      if (by === "none") continue;
      const buckets = bucketChats([...chats, archived], { ...ctx, ...chatListOptions(by, order), project: 1 });
      const sidebarKey = (id: number) => buckets.find((b) => b.chats.some((c) => c.id === id))?.key;
      assert.deepEqual(
        chats.map((c) => chatCluster(c, by, ctx).key),
        chats.map((c) => sidebarKey(c.id)),
        `${by} × ${order}`,
      );
      assert.equal(chatCluster(archived, by, ctx).key, "p1/archived");
    }
});

test("まとまりの中の固定: 固定したチャットのタブを前へ。固定どうし・ほかどうしの順と、チャットでないタブの位置は変えない", () => {
  const ids: Record<string, number> = { c1: 1, c2: 2, c3: 3, c4: 4 };
  const chatIdOf = (k: string) => ids[k] ?? null;
  const main = { ...head("p1/w:main", "worktree"), tabs: ["c1", "new", "c2", "c3"] };
  const wt = { ...head("p1/w:x", "worktree"), tabs: ["c4", "web"] };
  const clusters = pinnedTabsFirst([main, wt], chatIdOf, (id) => id === 2 || id === 3);
  assert.deepEqual(clusters.map((c) => [c.key, c.tabs]), [["p1/w:main", ["c2", "new", "c3", "c1"]], ["p1/w:x", ["c4", "web"]]]);
});

test("タブのまとめ方: 見た目の並びで落とす位置を、ペインの並びの位置に直す", () => {
  const pane = ["a", "b", "c", "d"];
  const display = ["a", "d", "b", "c"];
  assert.equal(paneIndexOf(0, display, pane), 0);
  // 見た目で 2 番目（d）の前 = ペインでは d の位置
  assert.equal(paneIndexOf(1, display, pane), 3);
  assert.equal(paneIndexOf(2, display, pane), 1);
  // いちばん後ろ
  assert.equal(paneIndexOf(4, display, pane), 4);
});

test("タブのまとめ方: 畳んだまとまりは、ペインで表示中のタブだけを残す", () => {
  const cluster = { ...head("p1/g2", "group"), tabs: ["a", "b", "c"] };
  assert.deepEqual(visibleClusterTabs(cluster, false, "b"), ["a", "b", "c"]);
  assert.deepEqual(visibleClusterTabs(cluster, true, "b"), ["b"]);
  // 表示中のタブがほかのまとまりにあれば、すべて隠す
  assert.deepEqual(visibleClusterTabs(cluster, true, "x"), []);
  assert.deepEqual(visibleClusterTabs(cluster, true, null), []);
});

test("タブのまとめ方: 隠したグループと、チャットもタブもないグループ（hideEmpty）を外す。表示中のタブがある隠したグループは畳んで残す", () => {
  const g1 = { ...head("p1/g1", "group", { group: group(1, 1) }), tabs: ["a"] };
  const g2 = { ...head("p1/g2", "group", { group: group(2, 2) }), tabs: ["b"] };
  const g3 = { ...head("p1/g3", "group", { group: group(3, 3) }), tabs: [] };
  const g4 = { ...head("p1/g4", "group", { group: group(4, 4) }), tabs: [] };
  const none = { ...head("p1/ungrouped", "ungrouped"), tabs: [] };
  const counts: Record<string, number> = { "p1/g3": 0, "p1/g4": 2, "p1/ungrouped": 0 };
  const countOf = (c: { key: string }) => counts[c.key] ?? 1;
  const all = [g1, g2, g3, g4, none];
  // 隠すものがなければそのまま
  assert.deepEqual(shownClusters(all, { hiddenGroups: new Set(), hideEmpty: false, countOf, active: null }).clusters.map((c) => c.key), all.map((c) => c.key));
  // g1 を隠す（表示中のタブがなければ外す）・チャットのない g3 を外す（チャットのある g4、グループなしは残す）
  const hidden = shownClusters(all, { hiddenGroups: new Set([1]), hideEmpty: true, countOf, active: "b" });
  assert.deepEqual(hidden.clusters.map((c) => c.key), ["p1/g2", "p1/g4", "p1/ungrouped"]);
  assert.deepEqual([...hidden.forced], []);
  // 隠した g1 のタブを表示中なら、畳んだ形で残す
  const forced = shownClusters(all, { hiddenGroups: new Set([1]), hideEmpty: false, countOf, active: "a" });
  assert.deepEqual(forced.clusters.map((c) => c.key), ["p1/g1", "p1/g2", "p1/g3", "p1/g4", "p1/ungrouped"]);
  assert.deepEqual([...forced.forced], ["p1/g1"]);
});

test("orderLikeSidebar: チャットのタブだけサイドバーの並びにし、ほかのタブの位置は変えない。並びにないチャットは後ろに今の順のまま", () => {
  const ids: Record<string, number> = { c1: 1, c2: 2, c3: 3, c9: 9, c8: 8 };
  const chatIdOf = (k: string) => ids[k] ?? null;
  const order = new Map([
    [3, 0],
    [1, 1],
    [2, 2],
  ]);
  assert.deepEqual(orderLikeSidebar(["c1", "new", "c2", "c9", "c3", "c8", "web"], chatIdOf, order), ["c3", "new", "c1", "c2", "c9", "c8", "web"]);
  // 変わらなければ同じ配列
  const same = ["c3", "new", "c1"];
  assert.equal(orderLikeSidebar(same, chatIdOf, order), same);
});

test("まとまりの名前を省略: グループ名・本体・ブランチ名の頭の 1 文字。プロジェクト名を添えたチップでもプロジェクト名は使わない。絵文字は切らない", () => {
  const group: BucketHead = { key: "g", kind: "group", label: "Kickoff · 開発", group: makeGroup(1, { name: "開発" }), projectId: 1 };
  assert.equal(clusterInitial(group), "開");
  const main: BucketHead = { key: "m", kind: "worktree", label: "本体 · main", place: { key: "", kind: "main", name: "main", title: "" } };
  assert.equal(clusterInitial(main), "本");
  const wt: BucketHead = { key: "w", kind: "worktree", label: "feature/x", place: { key: "/p", kind: "worktree", name: "feature/x", title: "" } };
  assert.equal(clusterInitial(wt), "f");
  assert.equal(clusterInitial({ key: "p", kind: "archived", label: "Kickoff · アーカイブ済み" }), "ア");
  assert.equal(clusterInitial({ key: "e", kind: "group", label: "x", group: makeGroup(2, { name: "🚀 リリース" }) }), "🚀");
});

const tabHead = (key: string): BucketHead => ({ key, kind: "group", label: key });

test("まとまり: チャットはチャットの（分からなければ作成先の）、新しいチャットは作成先の、ターミナルはフォルダの、ブラウザはその他", () => {
  const resolve: ClusterResolver = {
    chatById: (id) => (id === 1 ? makeChat(1) : undefined),
    draftOf: (key) => drafts[key],
    ofChat: (c) => tabHead(`chat:${c.id}`),
    ofTarget: ({ projectId, group, worktree }) => tabHead(`target:${projectId}:${group ?? ""}${worktree ? `:${worktree}` : ""}`),
    ofFolder: (projectId, cwd) => tabHead(`folder:${projectId}:${cwd}`),
  };
  const drafts: Record<string, { projectId: number; group?: number; worktree?: string }> = { "new:g": { projectId: 2, group: 4 }, "new:w": { projectId: 2, worktree: "/repo/a-wt" } };
  const of = (t: PanelTab) => tabClusterOf(t, resolve).key;
  assert.equal(of(chatTab(makeChat(1))), "chat:1");
  assert.equal(of(chatTab(makeChat(9))), "target:1:");
  assert.equal(of(newChatTab("new:g")), "target:2:4");
  // 作業場所別のまとまりの「新しいチャット」から始めたものは、そのワークツリーのまとまり
  assert.equal(of(newChatTab("new:w")), "target:2::/repo/a-wt");
  // 下書きが見つからないものはその他
  assert.equal(tabClusterOf(newChatTab("new:x"), resolve), OTHER_CLUSTER);
  assert.equal(of(terminalTab({ cwd: "/repo/a", label: "a", projectId: 3 })), "folder:3:/repo/a");
  assert.equal(tabClusterOf(browserTab(), resolve), OTHER_CLUSTER);
});

test("タスク別のタブ: タスクから始めた新しいチャットは、そのタスクのチャットと同じまとまりに入り、ほかの新しいチャットはタスクなし", () => {
  const task = makeChatTask(63, "direct");
  const ctx = { pending: approvalIndex([]), tasksOf: () => [task] };
  const drafts: Record<string, { projectId: number; task?: { number: number; name: string } }> = { "new:t": { projectId: 1, task: { number: 63, name: task.name } }, "new:x": { projectId: 1 } };
  const resolve: ClusterResolver = {
    chatById: (id) => makeChat(id, { task }),
    draftOf: (key) => drafts[key],
    ofChat: (c) => chatCluster(c, "task", ctx),
    ofTarget: (target) => draftHead(target, "task", ctx)!,
    ofFolder: () => OTHER_CLUSTER,
  };
  const tabs = [newChatTab("new:x"), chatTab(makeChat(1)), newChatTab("new:t")];
  const clusters = clusterTabs(tabs.map((t) => t.key), (key) => tabClusterOf(tabs.find((t) => t.key === key)!, resolve));
  assert.deepEqual(
    clusters.map((c) => [c.key, c.tabs]),
    [
      ["p1/t:63", [tabs[1].key, "new:t"]],
      ["p1/t:none", ["new:x"]],
    ],
  );
});

test("チップの並べ替え: 出していないグループ（ここでは 2）の位置は変わらない", () => {
  // 見えているチップは 1・3・4
  assert.deepEqual(moveClusterGroup([1, 2, 3, 4], null, 4, 3, "before"), { ids: [1, 2, 4, 3], spot: null });
  assert.deepEqual(moveClusterGroup([1, 2, 3, 4], null, 1, 3, "after"), { ids: [2, 3, 1, 4], spot: null });
});

test("チップの並べ替え: サイドバーの「No Chat Group」をまたいだら、その位置も変わる（サイドバーの見出しを落としたときと同じ）", () => {
  // サイドバーは 1・No Chat Group・2・3
  assert.deepEqual(moveClusterGroup([1, 2, 3], [1], 3, 1, "before"), { ids: [3, 1, 2], spot: [3, 1] });
  assert.deepEqual(moveClusterGroup([1, 2, 3], [1], 1, 2, "after"), { ids: [2, 1, 3], spot: [] });
  assert.deepEqual(moveClusterGroup([1, 2, 3], [1], 3, 2, "before"), { ids: [1, 3, 2], spot: null });
});

test("チップの並べ替え: もうないグループの上なら、何も変えない", () => {
  assert.equal(moveClusterGroup([1, 2], null, 1, 9, "after"), null);
});
