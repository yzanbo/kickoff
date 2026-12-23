// GitHub 側のブランチを消す手順: 消す直前に全部を聞き直し、消せなくなっていたら・先が動いていたら消さない（GitHub の答えは偽物、消すのは一時の手元のリモート）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { Project } from "@shared/projects/types";
import type { RemoteBranchFacts, RemoteDeleteRequest } from "@shared/worktrees/remoteBranch";
import { bareRemote, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { createWorkplaceKit } from "@/foundation/core/workplace/kit";
import { RemoteBranches } from "./remoteBranches";

const ok = <T,>(value: T) => ({ ok: true as const, value });

/** origin に main・feat・team/feat のあるリポジトリと、feat の PR がマージ済みだと答える GitHub */
function world() {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  const remote = bareRemote();
  git("remote", "add", "origin", remote);
  const commit = (message: string) => git("commit-tree", "main^{tree}", "-p", "main", "-m", message).trim();
  const tip = commit("feat");
  git("branch", "feat", tip);
  git("push", "-q", "origin", "main", "feat", "feat:team/feat");
  const project = { id: 1, repo_path: dir, github_account: null } as Project;
  let facts: Partial<RemoteBranchFacts> = {};
  /** 答えたあと、消す前に起きること */
  let after = () => {};
  /** 移る予約の元に選ばれたブランチ */
  let held = "";
  const tipOnRemote = () => gitIn(remote)("for-each-ref", "--format=%(objectname)", "refs/heads/feat").trim() || null;
  const branches = new RemoteBranches({ workplace: createWorkplaceKit(), moveBases: { reservedBy: async (_repo, refs) => (refs.includes(held) ? { chat: "続き", ref: held } : null), assertFree: async (_repo, refs) => { if (refs.includes(held)) throw new Error("移る予約の元です"); } }, limitMs: 5_000 });
  branches.provide({
    check: async () => {
      const answer = { has_github: true, repo: ok({ host: "github.com", name: "o/r" }), tip: ok(tipOnRemote()), default_branch: ok("main"), protected: ok(false), base_of: ok([]), open: ok([]), merged: ok([{ number: 5, head: tip }]), ...facts };
      after();
      return { facts: answer, merged_heads: [tip] };
    },
  });
  const request: RemoteDeleteRequest = { target: { remote: "origin", branch: "feat" }, seen_tip: tip };
  return {
    git, remote, tip, commit, project, branches, request, tipOnRemote,
    answer: (patch: Partial<RemoteBranchFacts>) => void (facts = patch),
    hold: (ref: string) => void (held = ref),
    beforeDelete: (run: () => void) => void (after = run),
  };
}

test("消せると確かめられたら、GitHub 側の同じ名前のブランチだけを消す。もうなければ何もしない", async () => {
  const w = world();
  await w.branches.remove(w.project, w.request);
  assert.equal(w.tipOnRemote(), null);
  assert.deepEqual(gitIn(w.remote)("for-each-ref", "--format=%(refname:short)", "refs/heads").trim().split("\n"), ["main", "team/feat"]);
  assert.equal(w.git("for-each-ref", "refs/remotes/origin/feat").trim(), "", "手元の記録も残さない");
  await w.branches.remove(w.project, w.request);
});

test("消す直前に確かめ直して、消せなくなっていたら理由を投げて残す（PR が開いた・聞けない・見たときと先が違う）", async () => {
  const w = world();
  w.answer({ open: ok([8]) });
  await assert.rejects(w.branches.remove(w.project, w.request), /このブランチの PR（#8）がまだ開いている/);
  w.answer({ merged: { ok: false, reason: "つながりません" } });
  await assert.rejects(w.branches.remove(w.project, w.request), /確かめられませんでした（つながりません）/);
  w.answer({});
  await assert.rejects(w.branches.remove(w.project, { ...w.request, seen_tip: "0".repeat(40) }), /確かめたあとで GitHub 側のコミットが変わった/);
  assert.equal(w.tipOnRemote(), w.tip);
});

test("手元の控え（refs/remotes）を元に移る予約があれば、どのチャットの予約かを出して消させない", async () => {
  const w = world();
  w.hold("refs/remotes/origin/feat");
  assert.deepEqual((await w.branches.check(w.project, w.request.target)).verdict, { kind: "move_base", branch: "origin/feat", chat: "続き" });
  await assert.rejects(w.branches.remove(w.project, w.request), /チャット「続き」が、ブランチ「origin\/feat」を元に移る予約をしています/);
  assert.equal(w.tipOnRemote(), w.tip);
});

test("確かめ直してから消すまでの間にコミットが足されたら、リモートが断って残り、理由を分かる文で伝える", async () => {
  const w = world();
  const added = w.commit("ほかの人のコミット");
  w.beforeDelete(() => void w.git("push", "-q", "--force", w.remote, `${added}:refs/heads/feat`));
  await assert.rejects(w.branches.remove(w.project, w.request), /確かめたあとで GitHub 側のコミットが変わった/);
  assert.equal(w.tipOnRemote(), added);
});

test("タグを一緒に送る設定（push.followTags）でも、手元だけのタグは送らない", async () => {
  const w = world();
  w.git("config", "push.followTags", "true");
  w.git("tag", "-a", "v1", "-m", "手元だけ", "main");
  await w.branches.remove(w.project, w.request);
  assert.equal(w.tipOnRemote(), null);
  assert.equal(gitIn(w.remote)("tag").trim(), "");
});

test("聞く関数がない・聞くのに失敗したら「確かめられない」。プッシュした印は、手元の記録と追いかけ先の設定から見る", async () => {
  const w = world();
  const target = { remote: "origin", branch: "feat" };
  const alone = new RemoteBranches({ workplace: createWorkplaceKit(), moveBases: { reservedBy: async () => null, assertFree: async () => {} } });
  assert.equal((await alone.check(w.project, target)).verdict.kind, "unknown");
  alone.provide({ check: async () => Promise.reject(new Error("壊れた答え")) });
  assert.deepEqual((await alone.check(w.project, target)).verdict, { kind: "unknown", reason: "壊れた答え" });

  w.answer({ tip: ok(null), merged: ok([]) });
  assert.equal((await w.branches.check(w.project, target)).verdict.kind, "deleted");
  assert.equal((await w.branches.check(w.project, { ...target, branch: "nothing" })).verdict.kind, "never_pushed");
});

test("ほかの人の fork の PR を取り出したブランチには、origin に同じ名前のブランチがあっても、消す相手がない", async () => {
  const w = world();
  assert.deepEqual((await w.branches.targetOf(w.project, "feat")).target, { remote: "origin", branch: "feat" });
  w.git("config", "branch.feat.remote", "https://github.com/you/r.git");
  w.git("config", "branch.feat.merge", "refs/heads/feat");
  assert.deepEqual(await w.branches.targetOf(w.project, "feat"), { target: null, crossed: null });
});

test("確かめ直してから消すまでの間に、手元の控えを元に移る予約ができたら、消さない", async () => {
  const w = world();
  w.beforeDelete(() => w.hold("refs/remotes/origin/feat"));
  await assert.rejects(w.branches.remove(w.project, w.request), /移る予約の元です/);
  assert.equal(w.tipOnRemote(), w.tip);
});
