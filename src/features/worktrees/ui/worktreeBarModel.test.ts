// ワークツリーの行の PR の出し方
import assert from "node:assert/strict";
import { test } from "vitest";
import { NO_PUBLISH_REMOTE } from "@shared/git/pushTarget";
import { EMPTY_QUERY, replaceData, settleData, startFetch, type QueryState } from "@/foundation/ui/query/queryState";
import { createdAnswer, prAvailabilityOf, prOfBranch, type PrAnswer } from "./worktreeBarModel";

const status = { branch: "feat", upstream: "origin/feat", publish_remote: "origin", head_remote: "origin" };

test("PR を作れる: 同じ名前のブランチの置き場所があれば、追いかけ先がなくても・名前がずれていても", () => {
  for (const upstream of ["origin/feat", "origin/develop", null]) assert.deepEqual(prAvailabilityOf({ ...status, upstream }), { readable: true, blocked: null });
  assert.deepEqual(prAvailabilityOf({ ...status, upstream: "fork/feat", publish_remote: null, head_remote: "fork" }), { readable: true, blocked: null });
});

test("PR を作れない理由: ブランチから外れている・同じ名前のブランチの置き場所を決められない・リモートがない、を分ける", () => {
  const none = { publish_remote: null, head_remote: null };
  const text = (s: Partial<typeof status> | object) => prAvailabilityOf({ ...status, ...s }).blocked?.text;
  assert.equal(text({ branch: null, upstream: null, head_remote: null }), "ブランチから外れているので、PR は作れません");
  assert.equal(text({ ...none, upstream: null }), "プッシュ先のリモートがないので、PR は作れません");
  const crossed = prAvailabilityOf({ ...status, ...none, upstream: "fork/develop" });
  assert.equal(crossed.readable, false);
  assert.equal(crossed.blocked?.text, "同じ名前のブランチのプッシュ先を決められないので、PR は作れません");
  assert.match(crossed.blocked?.title ?? "", /名前の違う「fork\/develop」/);
});

test("ほかの人の PR を取り出したブランチは、出した PR は聞けないが、公開するリモートへプッシュして作れる", () => {
  assert.deepEqual(prAvailabilityOf({ ...status, upstream: null, head_remote: null }), { readable: false, blocked: null });
});

test("追いかけ先がリモートから消え、ほかにプッシュ先を決められないブランチは、前に出した PR は聞けるが、新しくは作れない", () => {
  assert.deepEqual(prAvailabilityOf({ ...status, upstream: null, publish_remote: null, head_remote: "fork" }), {
    readable: true,
    blocked: { text: "プッシュ先のリモートがないので、PR は作れません", title: NO_PUBLISH_REMOTE },
  });
});

test("ブランチを切り替えたら、新しい答えが届くまで前のブランチの PR を出さない（まだないとも言わない）", () => {
  const pr = { number: 5, title: "feat", url: "u", state: "MERGED" as const, is_draft: false };
  assert.equal(prOfBranch({ branch: "feat", pr }, "feat"), pr);
  assert.equal(prOfBranch({ branch: "feat", pr: null }, "feat"), null);
  assert.equal(prOfBranch({ branch: "feat", pr }, "next"), undefined);
  assert.equal(prOfBranch({ branch: "feat", pr }, null), undefined);
  assert.equal(prOfBranch(undefined, "feat"), undefined);
});

test("作った PR: 頼んだときのブランチの答えとして入れる。作っている間にブランチを切り替えていたら、いまのブランチの答えを変えない", () => {
  const pr = { number: 5, title: "feat", url: "u", state: "OPEN" as const, is_draft: false };
  const answered = (branch: string) => settleData(startFetch(EMPTY_QUERY as QueryState<PrAnswer>, branch), branch, { branch, pr: null });
  assert.deepEqual(replaceData(answered("feat"), "feat", createdAnswer("feat", pr)).data, { branch: "feat", pr });
  assert.deepEqual(replaceData(answered("next"), "feat", createdAnswer("feat", pr)), answered("next"));
});
