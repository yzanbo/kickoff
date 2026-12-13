// ⌘K のコミットの検索が覚える記録（作業場所ごと・範囲の参照が動いたら読み直す・数と時間で手放す）のテスト。
// 読み直したかは、範囲の外の参照 refs/replace で題を差し替えて見る（範囲の参照は動かないので、覚えた記録を使えば前の題のまま）
import assert from "node:assert/strict";
import { test } from "vitest";
import { commitFile, gitRepo } from "@/foundation/core/testing/gitRepo";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { createCommitSearch } from "./commitSearch";

/** 題が title のコミットを 1 つ持つ作業場所と、そのコミットの題を差し替える関数 */
function repoWith(title: string) {
  const { dir, git } = gitRepo({ files: { "a.txt": "one\n" } });
  commitFile(dir, "b.txt", "bee\n", title);
  const hash = git("rev-parse", "HEAD").trim();
  const retitle = (next: string) => git("replace", "-f", hash, git("commit-tree", "-p", `${hash}^`, "-m", next, `${hash}^{tree}`).trim());
  return { dir, git, retitle };
}

const titles = (found: { commits: { subject: string }[] }) => found.commits.map((c) => c.subject);

test("コミットの検索: 範囲の参照が同じ間は覚えた記録で照合し、範囲の参照が動いたら読み直す", async () => {
  const search = createCommitSearch(manualClock());
  const { dir, git, retitle } = repoWith("ログインを直す");
  assert.deepEqual(titles(await search.search(dir, "ろぐいん")), ["ログインを直す"]);
  retitle("画面を足す");
  assert.deepEqual(titles(await search.search(dir, "ろぐいん")), ["ログインを直す"]);
  // 範囲の参照（ここではブランチ）が増えたら読み直す
  git("branch", "topic");
  assert.deepEqual(titles(await search.search(dir, "画面")), ["画面を足す"]);
  assert.deepEqual(titles(await search.search(dir, "ろぐいん")), []);
});

test("コミットの検索: 記録は作業場所ごとに持ち、2 つを超えたら使ったのが古いものから手放す・探さないまま 5 分で手放す", async () => {
  const clock = manualClock();
  const search = createCommitSearch(clock);
  const a = repoWith("あの題");
  const b = repoWith("べつの題");
  const c = repoWith("みっつめの題");
  assert.deepEqual(titles(await search.search(a.dir, "題")), ["あの題"]);
  assert.deepEqual(titles(await search.search(b.dir, "題")), ["べつの題"]);
  a.retitle("あの新しい題");
  b.retitle("べつの新しい題");
  // a はまだ覚えている（別の作業場所 b の記録とは混ざらない）
  assert.deepEqual(titles(await search.search(a.dir, "題")), ["あの題"]);
  // c を覚えると、使ったのがいちばん古い b を手放す（a は残る）
  assert.deepEqual(titles(await search.search(c.dir, "題")), ["みっつめの題"]);
  assert.deepEqual(titles(await search.search(b.dir, "題")), ["べつの新しい題"]);
  // 探さないまま 5 分経つと手放す
  c.retitle("みっつめの新しい題");
  await clock.advance(4 * 60_000);
  assert.deepEqual(titles(await search.search(c.dir, "題")), ["みっつめの題"]);
  await clock.advance(5 * 60_000);
  assert.deepEqual(titles(await search.search(c.dir, "題")), ["みっつめの新しい題"]);
  search.clear();
  assert.equal(clock.pending, 0);
});
