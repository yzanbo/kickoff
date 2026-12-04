// API のテスト: リセットで外れるコミットの見込みと、外れたコミットを Kickoff のゴミ箱に残して「戻す」でブランチを作り直す（共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { TRASH_KEEP_MS } from "@shared/trash/types";
import { setup } from "@/app/core/testing/testServer";
import { gitIn, gitRepo, bareRemote, commitFile } from "@/foundation/core/testing/gitRepo";

/** main に a（最初）・b・c・d を積み、リセット・見込み・ゴミ箱を呼ぶ関数を返す */
function resetSetup() {
  const ctx = setup({ features: ["git", "trash"] });
  const { call, project } = ctx;
  const { dir, git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "one\n" } });
  const base = `/api/projects/${project.id}/git`;
  const first = git("rev-parse", "HEAD").trim();
  commitFile(dir, "b.txt", "bee\n", "b を足す");
  commitFile(dir, "c.txt", "sea\n", "c を足す");
  commitFile(dir, "d.txt", "dee\n", "d を足す");
  const rev = (ref: string) => git("rev-parse", "--verify", "--quiet", ref).trim();
  const tip = rev("HEAD");
  const reset = (to: string, mode = "mixed") => call("POST", `${base}/branch-action`, { action: "reset", to, mode });
  const preview = async (to: string) => (await call("GET", `${base}/reset-preview?to=${to}`)).body;
  const trashList = async () => (await call("GET", `/api/projects/${project.id}/trash`)).body as { id: string; kind: string; label: string }[];
  const restore = (id: string) => call("POST", `/api/trash/${id}/restore`, {});
  const hasRef = (ref: string) => gitIn(dir)("for-each-ref", "--format=%(refname)", ref).trim() !== "";
  return { ...ctx, dir, git, first, tip, rev, reset, preview, trashList, restore, hasRef };
}

test("リセットの見込み: いまのブランチを除き、ほかのブランチ・リモートのブランチ・タグからたどれるものは数えない", async () => {
  const { preview, git, first, dir, call, project } = resetSetup();
  const base = `/api/projects/${project.id}/git`;
  const all = await preview(first);
  assert.equal(all.lost, 3);
  assert.deepEqual(all.lost_commits.map((c: { subject: string }) => c.subject), ["d を足す", "c を足す", "b を足す"]);

  // ほかのブランチに b まで残る
  git("branch", "keep", "HEAD~2");
  assert.equal((await preview(first)).lost, 2);
  // リモートのブランチに c まで残る
  const remote = bareRemote();
  git("remote", "add", "origin", remote);
  git("push", "-q", "origin", "HEAD~1:refs/heads/shared");
  git("fetch", "-q", "origin");
  assert.equal((await preview(first)).lost, 1);
  // タグに d が残れば、外れるものはない
  git("tag", "v1", "HEAD");
  assert.deepEqual(await preview(first), { lost: 0, lost_commits: [] });
  // いまの場所へのリセットでは外れない。「-」で始まる指定は断る
  assert.equal((await call("GET", `${base}/reset-preview?to=-x`)).status, 400);
  assert.equal((await preview("HEAD")).lost, 0);
  assert.equal(gitIn(dir)("rev-parse", "--abbrev-ref", "HEAD").trim(), "main");
});

test("リセット: 外れたコミットをゴミ箱に入れ（控えの参照）、戻すとそれを指すブランチを作り直す。外れなければ入れない", async () => {
  const { reset, first, tip, rev, trashList, restore, hasRef, git } = resetSetup();
  // 外れるものがない（いまの場所へのリセット）ならゴミ箱に入れない
  const none = await reset("HEAD", "soft");
  assert.equal(none.status, 200);
  assert.equal(none.body.trashed, null);
  assert.deepEqual(await trashList(), []);

  const done = await reset(first, "hard");
  assert.equal(done.status, 200);
  assert.equal(rev("HEAD"), first);
  assert.equal(done.body.trashed.label, "リセットで外れたコミット（main・3 件）");
  const id: string = done.body.trashed.trash_id;
  assert.equal(rev(`refs/kickoff/trash/${id}/branch`), tip);
  const listed = await trashList();
  assert.deepEqual(listed.map((i) => [i.id, i.kind, i.label]), [[id, "reset_commits", "リセットで外れたコミット（main・3 件）"]]);

  // main はリセットしたままなので、別の名前のブランチを作る（main は動かさない）
  git("branch", "main-restored", first);
  const back = await restore(id);
  assert.equal(back.status, 200);
  assert.equal(back.body.note, "ブランチ「main-restored-2」を作りました");
  assert.equal(rev("main-restored-2"), tip);
  assert.equal(rev("HEAD"), first);
  assert.equal(hasRef(`refs/kickoff/trash/${id}`), false);
  assert.deepEqual(await trashList(), []);
});

test("リセットのゴミ箱: 元のブランチがなければその名前で、もう含んでいれば作らずに戻す", async () => {
  const { reset, first, tip, rev, restore, git, hasRef } = resetSetup();
  const gone = (await reset(first, "hard")).body.trashed.trash_id;
  git("switch", "-q", "-c", "other");
  git("branch", "-D", "main");
  assert.equal((await restore(gone)).body.note, "ブランチ「main」を作りました");
  assert.equal(rev("main"), tip);

  git("switch", "-q", "main");
  const again = (await reset(first)).body.trashed.trash_id;
  git("reset", "-q", "--hard", tip);
  const back = await restore(again);
  assert.equal(back.status, 200);
  assert.equal(back.body.note, "「main」にもう入っています");
  assert.equal(hasRef("refs/heads/main-restored"), false);
});

test("リセットのゴミ箱: 3 日たったら控えの参照も消える。リセットが断られたら控えと項目を取り消す", async () => {
  const { reset, first, trashBin, trashClock, hasRef, trashList, git, dir } = resetSetup();
  const id = (await reset(first)).body.trashed.trash_id;
  git("reset", "-q", "--hard", "HEAD@{1}");
  trashClock.now += TRASH_KEEP_MS + 60_000;
  await trashBin.sweep();
  assert.deepEqual(await trashList(), []);
  assert.equal(hasRef(`refs/kickoff/trash/${id}`), false);

  // 途中の操作（衝突で止まったマージ）の間は断り、ゴミ箱にも控えにも残さない
  git("switch", "-q", "-c", "side", first);
  commitFile(dir, "d.txt", "side\n", "side で d");
  git("switch", "-q", "main");
  assert.throws(() => git("merge", "-q", "side"));
  const refused = await reset(first);
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /途中/);
  assert.deepEqual(await trashList(), []);
  assert.equal(hasRef("refs/kickoff/trash/"), false);
});
