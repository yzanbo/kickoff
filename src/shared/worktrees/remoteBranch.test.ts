// GitHub 側のブランチを消してよいかの決まり: 表の全部の行と、事実の組み合わせの総当たり（消せるのは、全部を聞けて、マージされたときのままのときだけ）
import assert from "node:assert/strict";
import { test } from "vitest";
import { OUTSIDE } from "@shared/foundation/tracking";
import { remoteTargetOf, remoteVerdict, verdictNotes, type Asked, type RemoteBranchFacts } from "./remoteBranch";

const ok = <T,>(value: T): Asked<T> => ({ ok: true, value });
const failed = (reason = "つながりません"): { ok: false; reason: string } => ({ ok: false, reason });

/** 消せるときの事実 */
const deletable: RemoteBranchFacts = {
  branch: "feat",
  has_github: true,
  repo: ok({ host: "github.com", name: "o/r" }),
  tip: ok("aaa"),
  tracked: true,
  default_branch: ok("main"),
  protected: ok(false),
  base_of: ok([]),
  open: ok([]),
  merged: ok([{ number: 7, head: "aaa" }]),
};
const verdict = (patch: Partial<RemoteBranchFacts> = {}) => remoteVerdict({ ...deletable, ...patch });

test("remoteVerdict: 表の全部の行（上の行が先）", () => {
  assert.deepEqual(verdict(), { kind: "deletable", tip: "aaa", pr: 7 });
  assert.deepEqual(verdict({ has_github: false, repo: failed() }), { kind: "none" });
  assert.deepEqual(verdict({ repo: failed("プッシュ用の URL が 2 つあります") }), { kind: "unknown", reason: "プッシュ用の URL が 2 つあります" });
  assert.deepEqual(verdict({ tip: ok(null), tracked: false, merged: ok([]) }), { kind: "never_pushed" });
  assert.deepEqual(verdict({ tip: ok(null), tracked: true, merged: failed() }), { kind: "deleted" });
  assert.deepEqual(verdict({ tip: ok(null), tracked: false }), { kind: "deleted" });
  assert.deepEqual(verdict({ default_branch: ok("feat"), base_of: ok([3]) }), { kind: "default" });
  assert.deepEqual(verdict({ default_branch: ok("feat"), protected: ok(true) }), { kind: "default" });
  assert.deepEqual(verdict({ protected: ok(true), base_of: ok([3]) }), { kind: "protected" });
  assert.deepEqual(verdict({ protected: failed("見えません") }), { kind: "unknown", reason: "見えません" });
  assert.deepEqual(verdict({ base_of: ok([3, 4]), open: ok([5]) }), { kind: "base_of", prs: [3, 4] });
  assert.deepEqual(verdict({ open: ok([5]) }), { kind: "open", prs: [5] });
  assert.deepEqual(verdict({ tip: ok("bbb"), merged: ok([{ number: 7, head: "aaa" }, { number: 9, head: "ccc" }]) }), { kind: "added_after_merge", pr: 9 });
  assert.deepEqual(verdict({ merged: ok([]) }), { kind: "not_merged" });
  assert.equal(verdict({ default_branch: ok(null) }).kind, "unknown");
  // 同じ名前で何度も PR を出したときは、いまの先と同じものを選ぶ
  assert.deepEqual(verdict({ merged: ok([{ number: 9, head: "ccc" }, { number: 7, head: "aaa" }]) }), { kind: "deletable", tip: "aaa", pr: 7 });
});

test("remoteVerdict: 総当たりで、消せるのは全部を聞けて条件がそろったときだけ（1 つでも聞けなければ、消せるとは言わない）", () => {
  const choices: { [K in keyof Omit<RemoteBranchFacts, "branch">]: RemoteBranchFacts[K][] } = {
    has_github: [true, false],
    repo: [deletable.repo, failed()],
    tip: [ok("aaa"), ok("bbb"), ok(null), failed()],
    tracked: [true, false],
    default_branch: [ok("main"), ok("feat"), ok(null), failed()],
    protected: [ok(false), ok(true), failed()],
    base_of: [ok([]), ok([1]), failed()],
    open: [ok([]), ok([2]), failed()],
    merged: [ok([{ number: 7, head: "aaa" }]), ok([]), failed()],
  };
  let all: RemoteBranchFacts[] = [deletable];
  for (const [key, values] of Object.entries(choices)) all = all.flatMap((f) => values.map((value) => ({ ...f, [key]: value })));
  assert.equal(all.length, 2 * 2 * 4 * 2 * 4 * 3 * 3 * 3 * 3);
  // プッシュした印は、GitHub に残っているブランチの判定には使わない
  assert.deepEqual(all.filter((f) => remoteVerdict(f).kind === "deletable"), [deletable, { ...deletable, tracked: false }]);
});

test("remoteTargetOf: 相手はいつも手元と同じ名前。リモートは、追いかけ先の名前が同じならそのリモート、違うかなければ公開するリモート（origin か、1 つだけのもの）", () => {
  const tracking = (remote: string, branch: string, gone = false) => ({ remote, branch, gone });
  assert.deepEqual(remoteTargetOf("feat", tracking("fork", "feat"), ["origin", "fork"]), { target: { remote: "fork", branch: "feat" }, crossed: null });
  assert.deepEqual(remoteTargetOf("feat", tracking("fork", "feat", true), ["origin", "fork"]), { target: { remote: "fork", branch: "feat" }, crossed: null });
  assert.deepEqual(remoteTargetOf("feat", tracking("origin", "develop"), ["origin"]), { target: { remote: "origin", branch: "feat" }, crossed: "origin/develop" });
  assert.deepEqual(remoteTargetOf("feat", tracking("upstream", "main"), ["origin", "upstream"]), { target: { remote: "origin", branch: "feat" }, crossed: "upstream/main" });
  assert.deepEqual(remoteTargetOf("feat", tracking("upstream", "main"), ["upstream"]), { target: { remote: "upstream", branch: "feat" }, crossed: "upstream/main" });
  assert.deepEqual(remoteTargetOf("feat", null, ["origin"]), { target: { remote: "origin", branch: "feat" }, crossed: null });
  assert.deepEqual(remoteTargetOf("feat", null, ["github"]), { target: { remote: "github", branch: "feat" }, crossed: null });
  assert.deepEqual(remoteTargetOf("feat", null, ["fork", "github"]), { target: null, crossed: null });
  assert.deepEqual(remoteTargetOf("feat", null, []), { target: null, crossed: null });
  // ほかの人の PR を取り出したブランチは、origin に同じ名前のブランチがあっても相手がない
  assert.deepEqual(remoteTargetOf("feat", OUTSIDE, ["origin"]), { target: null, crossed: null });
});

test("verdictNotes: 名前の違う追いかけ先は消さないと添える。同じ名前のブランチがなければ、追いかけ先のことだけを書く", () => {
  assert.deepEqual(verdictNotes({ kind: "none" }, "origin/develop"), []);
  assert.deepEqual(verdictNotes({ kind: "deleted" }, null), ["GitHub 側は削除済みです"]);
  const crossed = "追いかけ先は「origin/develop」です。名前が違うので、「origin/develop」は消しません";
  assert.deepEqual(verdictNotes({ kind: "never_pushed" }, "origin/develop"), [crossed]);
  assert.deepEqual(verdictNotes({ kind: "deleted" }, "origin/develop"), [crossed]);
  assert.deepEqual(verdictNotes({ kind: "open", prs: [3, 5] }, "origin/develop"), ["このブランチの PR（#3・#5）がまだ開いているので、消せません", crossed]);
});
