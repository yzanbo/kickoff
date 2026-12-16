// タスクの GitHub 紐づけの状態の覚えと待ち方（GitHub に聞く関数は偽物・時計は手で進める）
import assert from "node:assert/strict";
import { test } from "vitest";
import { fakeLoader, settle } from "@shared/foundation/testing/async";
import { makeGitHubItemSummary } from "@shared/github/testing";
import type { GitHubItemLookup, GitHubNumberRef } from "@shared/github/types";
import { makeProject } from "@shared/projects/testing";
import { makeTaskGitHubLink } from "@shared/tasks/testing";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { createTaskGitHubStates, GITHUB_WAIT_READ_MS, GITHUB_WAIT_SEND_MS, TASK_GITHUB_MISSING, TASK_GITHUB_PENDING } from "./githubStates";

function setupStates() {
  const clock = manualClock();
  const loader = fakeLoader<{ account: string | null; refs: readonly GitHubNumberRef[] }, GitHubItemLookup[]>();
  const states = createTaskGitHubStates(clock);
  states.provide({
    lookupItems: (project, refs) => loader.load({ account: project.github_account, refs }),
    linkedRepo: async () => ({ host: "github.com", repo: "owner/repo" }),
  });
  /** n 回目に聞いたものに答える */
  const answer = (n: number, results: GitHubItemLookup[]) => {
    const call = loader.calls[n];
    assert.ok(call, `${n + 1} 回目の問い合わせがありません`);
    call.resolve(results);
  };
  return { clock, loader, states, answer };
}

const project = makeProject(1, { github_account: "work" });
const pr1 = makeTaskGitHubLink(1);
const pr2 = makeTaskGitHubLink(2);
const found = (n: number, patch = {}): GitHubItemLookup => ({ status: "found", item: makeGitHubItemSummary(n, patch) });
const offline = "GitHub につながりませんでした。ネットワークを確かめてください";
/** GitHub につながらなかった（このときだけ待たない側へ） */
const unreachable: GitHubItemLookup = { status: "failed", reason: offline, unreachable: true };

test("答えを待って返す（ないものは理由つき）。同じ紐づけを聞いている間は新しく聞かずに待ち、同じ番号の PR と Issue は 1 回で聞く", async () => {
  const { loader, states, answer } = setupStates();
  const sameNumberIssue = makeTaskGitHubLink(3, { kind: "issue", number: 1, url: "https://github.com/owner/repo/issues/1" });
  const first = states.read(project, [pr1, pr2, sameNumberIssue], GITHUB_WAIT_SEND_MS);
  const second = states.read(project, [pr1], GITHUB_WAIT_SEND_MS);
  assert.deepEqual(
    loader.calls.map((c) => c.query),
    [
      {
        account: "work",
        refs: [
          { host: "github.com", repo: "owner/repo", number: 1 },
          { host: "github.com", repo: "owner/repo", number: 2 },
        ],
      },
    ],
  );
  answer(0, [found(1), { status: "missing" }]);
  assert.deepEqual(await first, [
    { id: 1, item: makeGitHubItemSummary(1), problem: null },
    { id: 2, item: null, problem: TASK_GITHUB_MISSING },
    { id: 3, item: makeGitHubItemSummary(1), problem: null },
  ]);
  assert.deepEqual(await second, [{ id: 1, item: makeGitHubItemSummary(1), problem: null }]);
});

test("待つのは waitMs まで: 間に合わなければ最後に確認したもの（なければ理由）を返し、遅れて届いた答えは聞いている途中のものとして待つ", async () => {
  const { clock, loader, states, answer } = setupStates();
  const r1 = states.read(project, [pr1], GITHUB_WAIT_SEND_MS);
  answer(0, [found(1)]);
  await r1;

  await clock.advance(1_000);
  const r2 = states.read(project, [pr1, pr2], GITHUB_WAIT_SEND_MS);
  assert.equal(loader.calls.length, 2);
  await clock.advance(GITHUB_WAIT_SEND_MS);
  assert.deepEqual(await r2, [
    { id: 1, item: makeGitHubItemSummary(1), problem: TASK_GITHUB_PENDING },
    { id: 2, item: null, problem: TASK_GITHUB_PENDING },
  ]);

  // 遅れた答えは新しく聞かずに待ち、届いたら（GitHub でマージされた）いまの状態にする
  const r3 = states.read(project, [pr1], GITHUB_WAIT_SEND_MS);
  assert.equal(loader.calls.length, 2);
  answer(1, [found(1, { state: "merged" }), found(2)]);
  assert.deepEqual(await r3, [{ id: 1, item: makeGitHubItemSummary(1, { state: "merged" }), problem: null }]);
});

test("つながらなければ最後に確認したものと理由。そのアカウント・ホストは 5 分待たず、裏で聞き直すのは 1 分に 1 回。聞けたら待つ形に戻す", async () => {
  const { clock, loader, states, answer } = setupStates();
  const r1 = states.read(project, [pr1], GITHUB_WAIT_SEND_MS);
  answer(0, [found(1)]);
  await r1;
  await clock.advance(1_000);
  const r2 = states.read(project, [pr1, pr2], GITHUB_WAIT_SEND_MS);
  answer(1, [unreachable, unreachable]);
  const stale = [
    { id: 1, item: makeGitHubItemSummary(1), problem: offline },
    { id: 2, item: null, problem: offline },
  ];
  assert.deepEqual(await r2, stale);

  // 1 分たつまでは聞かず、待たずに最後に確認したもの
  await clock.advance(30_000);
  assert.deepEqual(await states.read(project, [pr1, pr2], GITHUB_WAIT_SEND_MS), stale);
  assert.equal(loader.calls.length, 2);

  // 1 分たったら裏で聞き直す（待たない）
  await clock.advance(30_000);
  assert.deepEqual(await states.read(project, [pr1, pr2], GITHUB_WAIT_SEND_MS), stale);
  assert.equal(loader.calls.length, 3);
  answer(2, [found(1), found(2)]);
  await settle();

  // 聞けたので、次は待ついまの状態
  await clock.advance(1_000);
  const r5 = states.read(project, [pr1], GITHUB_WAIT_SEND_MS);
  assert.equal(loader.calls.length, 4);
  answer(3, [found(1, { state: "closed" })]);
  assert.deepEqual(await r5, [{ id: 1, item: makeGitHubItemSummary(1, { state: "closed" }), problem: null }]);
});

test("5 分たてば、つながらないままでも待つ形に戻す。アカウントが違えば別に聞いて覚える", async () => {
  const { clock, loader, states, answer } = setupStates();
  const r1 = states.read(project, [pr1], GITHUB_WAIT_SEND_MS);
  answer(0, [unreachable]);
  assert.deepEqual(await r1, [{ id: 1, item: null, problem: offline }]);

  // ほかのアカウントは待たない側にならない
  const other = states.read(makeProject(2, { github_account: null }), [pr1], GITHUB_WAIT_SEND_MS);
  assert.deepEqual(
    loader.calls.map((c) => c.query.account),
    ["work", null],
  );
  answer(1, [found(1)]);
  assert.deepEqual(await other, [{ id: 1, item: makeGitHubItemSummary(1), problem: null }]);

  await clock.advance(5 * 60_000);
  const r3 = states.read(project, [pr1], GITHUB_WAIT_SEND_MS);
  assert.equal(loader.calls.length, 3);
  answer(2, [found(1)]);
  assert.deepEqual(await r3, [{ id: 1, item: makeGitHubItemSummary(1), problem: null }]);
});

test("答えのあった失敗（使用量の上限・5xx など）では待たない側に入れず、次も聞いて待つ。つながらなかったあとも、答えのあった失敗で待つ形に戻す", async () => {
  const { clock, loader, states, answer } = setupStates();
  const limited = "GitHub の使用量の上限に達したか、権限がありません。しばらくしてから取り直してください";
  const r1 = states.read(project, [pr1], GITHUB_WAIT_SEND_MS);
  answer(0, [{ status: "failed", reason: limited, unreachable: false }]);
  assert.deepEqual(await r1, [{ id: 1, item: null, problem: limited }]);

  // すぐ次も聞いて待つ
  await clock.advance(1_000);
  const r2 = states.read(project, [pr1], GITHUB_WAIT_SEND_MS);
  assert.equal(loader.calls.length, 2);
  answer(1, [found(1)]);
  assert.deepEqual(await r2, [{ id: 1, item: makeGitHubItemSummary(1), problem: null }]);

  // つながらなかったあと、1 分たって裏で聞き直した答えが「答えのあった失敗」なら、待つ形に戻す
  await clock.advance(1_000);
  const r3 = states.read(project, [pr1], GITHUB_WAIT_SEND_MS);
  answer(2, [unreachable]);
  await r3;
  await clock.advance(60_000);
  await states.read(project, [pr1], GITHUB_WAIT_SEND_MS);
  assert.equal(loader.calls.length, 4);
  answer(3, [{ status: "failed", reason: limited, unreachable: false }]);
  await settle();
  await clock.advance(1_000);
  const r5 = states.read(project, [pr1], GITHUB_WAIT_SEND_MS);
  assert.equal(loader.calls.length, 5);
  answer(4, [found(1, { state: "closed" })]);
  assert.deepEqual(await r5, [{ id: 1, item: makeGitHubItemSummary(1, { state: "closed" }), problem: null }]);
});

test("遅れて届いた古い「つながらない」（あとの答えより前に聞き始めたもの）では、待たない側に入れない", async () => {
  const { clock, loader, states, answer } = setupStates();
  // pr1 を聞いている途中（時間切れまで止まる）に、pr2 を聞いて答えがある
  const slow = states.read(project, [pr1], GITHUB_WAIT_SEND_MS);
  await clock.advance(GITHUB_WAIT_SEND_MS);
  await slow;
  const r2 = states.read(project, [pr2], GITHUB_WAIT_SEND_MS);
  answer(1, [found(2)]);
  await r2;
  // そのあと pr1 の古い問い合わせが「つながらない」で終わっても、次は聞いて待つ
  answer(0, [unreachable]);
  await settle();
  await clock.advance(1_000);
  const r3 = states.read(project, [pr1, pr2], GITHUB_WAIT_SEND_MS);
  assert.equal(loader.calls.length, 3);
  answer(2, [found(1), found(2, { state: "closed" })]);
  assert.deepEqual(await r3, [
    { id: 1, item: makeGitHubItemSummary(1), problem: null },
    { id: 2, item: makeGitHubItemSummary(2, { state: "closed" }), problem: null },
  ]);
});

test("紐づけがなければ聞かない。GitHub をつないでいなければ理由と連携先なし。聞く関数が投げても投げない", async () => {
  const { loader, states } = setupStates();
  assert.deepEqual(await states.read(project, [], GITHUB_WAIT_SEND_MS), []);
  assert.equal(loader.calls.length, 0);
  assert.deepEqual(await states.linkedRepo(project), { host: "github.com", repo: "owner/repo" });

  const bare = createTaskGitHubStates(manualClock());
  assert.deepEqual(await bare.read(project, [pr1], GITHUB_WAIT_SEND_MS), [{ id: 1, item: null, problem: "GitHub に聞けません" }]);
  assert.equal(await bare.linkedRepo(project), null);

  const broken = createTaskGitHubStates(manualClock());
  broken.provide({
    lookupItems: () => {
      throw new Error("壊れた");
    },
    linkedRepo: () => Promise.reject(new Error("壊れた")),
  });
  assert.deepEqual(await broken.read(project, [pr1], GITHUB_WAIT_SEND_MS), [{ id: 1, item: null, problem: TASK_GITHUB_PENDING }]);
  assert.equal(await broken.linkedRepo(project), null);
});

test("resolveNumber: 連携先のリポジトリで番号を引いて要約を返す。ない・聞けない・間に合わないときは URL を頼む理由で投げる", async () => {
  const { clock, loader, states, answer } = setupStates();
  const r1 = states.resolveNumber(project, 7, GITHUB_WAIT_READ_MS);
  await settle();
  assert.deepEqual(
    loader.calls.map((c) => c.query),
    [{ account: "work", refs: [{ host: "github.com", repo: "owner/repo", number: 7 }] }],
  );
  answer(0, [found(7, { kind: "issue" })]);
  assert.deepEqual(await r1, makeGitHubItemSummary(7, { kind: "issue" }));

  const r2 = states.resolveNumber(project, 8, GITHUB_WAIT_READ_MS);
  await settle();
  answer(1, [{ status: "missing" }]);
  await assert.rejects(r2, { message: "連携先 owner/repo の #8 は GitHub で見つからないか、このアカウントでは見られません（ほかのリポジトリなら URL で渡してください）" });

  const r3 = states.resolveNumber(project, 9, GITHUB_WAIT_READ_MS);
  await settle();
  answer(2, [unreachable]);
  await assert.rejects(r3, { message: `連携先 owner/repo の #9 を GitHub に聞けませんでした（${offline}）。PR・Issue の URL を渡してください` });

  // 聞けなかったホストでも、頼まれた番号は聞く（待つのは waitMs まで）
  const r4 = states.resolveNumber(project, 10, GITHUB_WAIT_READ_MS);
  await settle();
  assert.equal(loader.calls.length, 4);
  await clock.advance(GITHUB_WAIT_READ_MS);
  await assert.rejects(r4, { message: "連携先 owner/repo の #10 について、GitHub の答えが 10 秒ありませんでした。PR・Issue の URL を渡してください" });
});

test("resolveNumber: 連携先がない・GitHub をつないでいなければ、聞かずに URL を頼む理由で投げる", async () => {
  const noLink = createTaskGitHubStates(manualClock());
  const loader = fakeLoader<GitHubNumberRef[], GitHubItemLookup[]>();
  noLink.provide({ lookupItems: (_p, refs) => loader.load([...refs]), linkedRepo: async () => null });
  await assert.rejects(noLink.resolveNumber(project, 1, GITHUB_WAIT_READ_MS), { message: "このプロジェクトには GitHub の連携先がないので、番号だけでは紐づけられません。PR・Issue の URL を渡してください" });
  assert.equal(loader.calls.length, 0);
  await assert.rejects(createTaskGitHubStates(manualClock()).resolveNumber(project, 1, GITHUB_WAIT_READ_MS), { message: "GitHub に聞けません。PR・Issue の URL を渡してください" });
});
