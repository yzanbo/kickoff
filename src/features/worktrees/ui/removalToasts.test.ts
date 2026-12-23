import assert from "node:assert/strict";
import { test } from "vitest";
import type { ProgressToast } from "@/foundation/ui/kit/toast";
import type { WorktreeCleanupEvent, WorktreeCleanupJob } from "@shared/worktrees/cleanup";
import { createRemovalToasts } from "./removalToasts";

/** 出したトーストとダイアログを順に書き留める偽物 */
function fakeDeps() {
  const log: string[] = [];
  let next = 1;
  const progress = (message: string): ProgressToast => {
    const id = next++;
    log.push(`#${id} busy ${message}`);
    return {
      update: (m) => void log.push(`#${id} busy ${m}`),
      done: (m) => void log.push(`#${id} done ${m}`),
      fail: (m) => void log.push(`#${id} fail ${m}`),
      close: () => void log.push(`#${id} close`),
    };
  };
  return { log, deps: { progress, notify: (m: string) => void log.push(`notify ${m}`), fail: (t: string) => void log.push(`dialog ${t}`) } };
}

const job: WorktreeCleanupJob & { path: string } = { id: "c1", project_id: 1, path: "/r-worktrees/feat-x", branch: "feat-x", window_id: "main", steps: ["pull"] };
const ev = (patch: Partial<WorktreeCleanupEvent> & Pick<WorktreeCleanupEvent, "state">) => ({ ...job, ...patch }) as WorktreeCleanupEvent;

test("後片付けがなければ、1 つのトーストが「消しています…」から「消しました」に替わる", () => {
  const { log, deps } = fakeDeps();
  createRemovalToasts(deps).begin(1, job.path, "feat-x").removed(null);
  assert.deepEqual(log, ["#1 busy ワークツリー「feat-x」を消しています…", "#1 done ワークツリー「feat-x」を消しました"]);
});

test("後片付けがあれば、同じトーストで「後片付けをしています…」→ 進み具合 → 「片付けました」と続ける", () => {
  const { log, deps } = fakeDeps();
  const toasts = createRemovalToasts(deps);
  toasts.begin(1, job.path, "feat-x").removed("c1");
  toasts.receive(ev({ state: "progress", step: "trash_copy", progress: 0.4 }));
  toasts.receive(ev({ state: "done" }));
  assert.deepEqual(log, [
    "#1 busy ワークツリー「feat-x」を消しています…",
    "#1 busy ワークツリー「feat-x」の後片付けをしています…",
    "#1 busy ワークツリー「feat-x」をゴミ箱へ移しています…（40%）",
    "#1 done ワークツリー「feat-x」を片付けました",
  ]);
});

test("後片付けの知らせが応答より先に届いても、文を戻さず、済んだあとの応答では何もしない", () => {
  const { log, deps } = fakeDeps();
  const toasts = createRemovalToasts(deps);
  const handle = toasts.begin(1, job.path, "feat-x");
  toasts.receive(ev({ state: "progress", step: "trash_copy", progress: 0.1 }));
  handle.removed("c1");
  toasts.receive(ev({ state: "done" }));
  handle.removed("c1");
  assert.deepEqual(log, [
    "#1 busy ワークツリー「feat-x」を消しています…",
    "#1 busy ワークツリー「feat-x」をゴミ箱へ移しています…（10%）",
    "#1 done ワークツリー「feat-x」を片付けました",
  ]);
});

test("すぐ済ませる手順で消せなければ、トーストを閉じてダイアログ。後片付けの失敗も、トーストを閉じてダイアログ", () => {
  const { log, deps } = fakeDeps();
  const toasts = createRemovalToasts(deps);
  toasts.begin(1, job.path, "feat-x").failed("ワークツリーを消せませんでした", "作業中のチャットがあります");
  toasts.begin(1, job.path, "feat-x").removed("c1");
  toasts.receive(ev({ state: "failed", errors: [{ step: "pull", message: "手元に変更があります" }] }));
  assert.deepEqual(log, [
    "#1 busy ワークツリー「feat-x」を消しています…",
    "#1 close",
    "dialog ワークツリーを消せませんでした",
    "#2 busy ワークツリー「feat-x」を消しています…",
    "#2 busy ワークツリー「feat-x」の後片付けをしています…",
    "#2 close",
    "dialog 本体を最新にできませんでした",
  ]);
});

test("後片付けの途中のものを重ねて頼んで断られても、前のトーストで最後まで続ける", () => {
  const { log, deps } = fakeDeps();
  const toasts = createRemovalToasts(deps);
  toasts.begin(1, job.path, "feat-x").removed("c1");
  toasts.begin(1, job.path, "feat-x").failed("ワークツリーを消せませんでした", "消している途中です");
  toasts.receive(ev({ state: "done" }));
  assert.deepEqual(log.slice(-3), ["#2 close", "dialog ワークツリーを消せませんでした", "#1 done ワークツリー「feat-x」を片付けました"]);
});

test("このウィンドウで始めていない後片付け（AI の後始末・頼んだウィンドウを閉じていた）は、届いた知らせから新しいトーストを出す", () => {
  const { log, deps } = fakeDeps();
  const toasts = createRemovalToasts(deps);
  toasts.receive(ev({ state: "started" }));
  toasts.receive(ev({ state: "done" }));
  // 始まりを見ていない（済んだ知らせだけが届いた）ときは、済んだ文だけを出す
  toasts.receive(ev({ state: "done", path: "/r-worktrees/other", branch: null }));
  assert.deepEqual(log, ["#1 busy ワークツリー「feat-x」の後片付けをしています…", "#1 done ワークツリー「feat-x」を片付けました", "notify ワークツリー「other」を片付けました"]);
});

test("後片付けのない消去の知らせ（removed）は、このウィンドウで始めたなら応答とどちらが先でも「消しました」を 1 回だけ出し、始めていなければ新しく出す", () => {
  const { log, deps } = fakeDeps();
  const toasts = createRemovalToasts(deps);
  const removed = ev({ state: "removed", steps: [] });
  // 応答が先
  toasts.begin(1, job.path, "feat-x").removed(null);
  toasts.receive(removed);
  // 知らせが先
  const handle = toasts.begin(1, job.path, "feat-x");
  toasts.receive(removed);
  handle.removed(null);
  // AI の後始末（このウィンドウで始めていない）
  toasts.receive(removed);
  assert.deepEqual(log, [
    "#1 busy ワークツリー「feat-x」を消しています…",
    "#1 done ワークツリー「feat-x」を消しました",
    "#2 busy ワークツリー「feat-x」を消しています…",
    "#2 done ワークツリー「feat-x」を消しました",
    "notify ワークツリー「feat-x」を消しました",
  ]);
});

test("つなぎ直したとき、もう動いていない後片付けのトーストは「片付けました」と言わずに閉じ、動いているもの・応答を待っているものはそのまま続ける", async () => {
  const { log, deps } = fakeDeps();
  const toasts = createRemovalToasts(deps);
  const other = "/r-worktrees/feat-y";
  toasts.begin(1, job.path, "feat-x").removed("c1");
  toasts.begin(1, other, "feat-y").removed("c2");
  toasts.begin(1, "/r-worktrees/feat-z", "feat-z");
  await toasts.resync(async () => [{ ...job, id: "c2", path: other, branch: "feat-y" }]);
  // 動いているものは、そのあとの知らせで同じトーストを続ける
  toasts.receive(ev({ state: "progress", step: "pull", progress: null, path: other, branch: "feat-y" }));
  assert.deepEqual(log.slice(5), [
    "#1 done ワークツリー「feat-x」の後片付けは終わりました（接続が切れていた間に終わったため、結果は分かりません）",
    "#2 busy ワークツリー「feat-y」の後片付けをしています…",
  ]);
  // 聞き直せなければ何もしない
  await toasts.resync(async () => {
    throw new Error("切れている");
  });
  assert.equal(log.length, 7);
});

test("フォルダのない後片付け（GitHub 側のブランチだけ）は、2 つが同時に進んでも、名前と結果が混ざらない。つなぎ直しでも 1 つずつ見分ける", async () => {
  const { log, deps } = fakeDeps();
  const toasts = createRemovalToasts(deps);
  const remote = (id: string, branch: string) => ({ id, path: null, branch, steps: ["remote" as const] });
  toasts.receive(ev({ state: "started", ...remote("r1", "feat-a") }));
  toasts.receive(ev({ state: "started", ...remote("r2", "feat-b") }));
  toasts.receive(ev({ state: "failed", errors: [{ step: "remote", message: "断られました" }], ...remote("r1", "feat-a") }));
  toasts.receive(ev({ state: "done", ...remote("r2", "feat-b") }));
  assert.deepEqual(log, [
    "#1 busy GitHub 側のブランチ「feat-a」を消しています…",
    "#2 busy GitHub 側のブランチ「feat-b」を消しています…",
    "#1 close",
    "dialog GitHub 側のブランチを消せませんでした",
    "#2 done GitHub 側のブランチ「feat-b」を片付けました",
  ]);

  toasts.receive(ev({ state: "started", ...remote("r3", "feat-c") }));
  toasts.receive(ev({ state: "started", ...remote("r4", "feat-d") }));
  await toasts.resync(async () => [{ ...job, ...remote("r4", "feat-d") }]);
  assert.match(log.at(-1)!, /^#3 done GitHub 側のブランチ「feat-c」の後片付けは終わりました/);
});

test("手元のブランチだけを消したときは、「ブランチ「…」を消しました」を 1 回ずつ出す", () => {
  const { log, deps } = fakeDeps();
  const toasts = createRemovalToasts(deps);
  for (const [id, branch] of [["b1", "feat-a"], ["b2", "feat-b"]]) toasts.receive(ev({ state: "removed", id, path: null, branch, steps: [] }));
  assert.deepEqual(log, ["notify ブランチ「feat-a」を消しました", "notify ブランチ「feat-b」を消しました"]);
});
