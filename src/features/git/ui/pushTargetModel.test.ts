import assert from "node:assert/strict";
import { test } from "vitest";
import { NO_PUBLISH_REMOTE, type PushTarget } from "@shared/git/pushTarget";
import { pullsBeforeSync, pushButtonOf, pushTargetQuestion } from "./pushTargetModel";

const CROSSED: PushTarget = { kind: "crossed", upstream: "origin/develop", upstream_branch: "develop" };
const labels = (q: ReturnType<typeof pushTargetQuestion>) => q?.choices.map((c) => c.label);

test("プッシュのボタン: 公開するリモートか追いかけ先があれば押せ、追いかけ先がなければ「公開」。ブランチから外れていれば押せない", () => {
  assert.deepEqual(pushButtonOf({ branch: "feat", upstream: "origin/feat", publish_remote: "origin" }), { can: true, publish: false });
  assert.deepEqual(pushButtonOf({ branch: "feat", upstream: null, publish_remote: "github" }), { can: true, publish: true });
  // リモートが 2 つ以上で origin がなくても、追いかけ先があれば送れる
  assert.deepEqual(pushButtonOf({ branch: "feat", upstream: "fork/feat", publish_remote: null }), { can: true, publish: false });
  assert.deepEqual(pushButtonOf({ branch: "feat", upstream: null, publish_remote: null }), { can: false, publish: false });
  assert.deepEqual(pushButtonOf({ branch: null, upstream: null, publish_remote: "origin" }), { can: false, publish: false });
});

test("送り先の確かめ: 名前がずれているときだけ聞き、おすすめは同じ名前のブランチ", () => {
  assert.equal(pushTargetQuestion({ branch: "feat", target: { kind: "first" }, several_remotes: false, publish_remote: "origin" }), null);
  assert.equal(pushTargetQuestion({ branch: "feat", target: { kind: "same", upstream: "origin/feat" }, several_remotes: false, publish_remote: "origin" }), null);

  const question = pushTargetQuestion({ branch: "feat", target: CROSSED, several_remotes: false, publish_remote: "origin" });
  assert.equal(question?.title, "「feat」をどこへプッシュしますか？");
  assert.match(question?.message ?? "", /「feat」の変更が「develop」に直接入ります/);
  assert.deepEqual(labels(question), ["develop へプッシュ", "feat へプッシュ"]);
  assert.deepEqual(question?.choices.filter((c) => c.primary).map((c) => c.value), ["same_name"]);
});

test("送り先の確かめ: リモートが 2 つ以上なら、リモートの名前も出す", () => {
  const question = pushTargetQuestion({ branch: "feat", target: { ...CROSSED, upstream: "upstream/develop" }, several_remotes: true, publish_remote: "origin" });
  assert.deepEqual(labels(question), ["upstream/develop へプッシュ", "origin/feat へプッシュ"]);
});

test("送り先の確かめ: 同じ名前のブランチを公開するリモートを決められなければ、そのボタンを出さずに理由を書く", () => {
  const info = { branch: "feat", target: { ...CROSSED, upstream: "fork/develop" }, several_remotes: true, publish_remote: null };
  const question = pushTargetQuestion(info);
  assert.deepEqual(labels(question), ["fork/develop へプッシュ"]);
  assert.ok(question?.message?.includes(NO_PUBLISH_REMOTE));
  // PR の前は、選べるものがないので聞かない（理由はコアが断って伝える）
  assert.equal(pushTargetQuestion(info, { sameNameOnly: true }), null);
});

test("送り先の確かめ: PR を作る前は、同じ名前のブランチだけを出す", () => {
  const question = pushTargetQuestion({ branch: "feat", target: CROSSED, several_remotes: false, publish_remote: "origin" }, { sameNameOnly: true });
  assert.deepEqual(labels(question), ["feat へプッシュ"]);
});

test("コミットして同期: 遅れていれば先にプルする。同じ名前のブランチへ直すときは、名前の違う追いかけ先を取り込まない", () => {
  assert.deepEqual([pullsBeforeSync(0, undefined), pullsBeforeSync(2, undefined)], [false, true]);
  assert.equal(pullsBeforeSync(2, { to: "same_name", seen_upstream: "origin/develop" }), false);
  assert.equal(pullsBeforeSync(2, { to: "upstream", seen_upstream: "origin/develop" }), true);
});
