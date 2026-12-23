import assert from "node:assert/strict";
import { test } from "vitest";
import { acceptsDestination, NO_PUBLISH_REMOTE, pushBlockedBy, pushTargetOf, type PushDestination } from "./pushTarget";

const tracking = (remote: string, branch: string, gone = false) => ({ remote, branch, gone });

test("送り先: 追いかけ先がない・消えていれば first、名前が同じなら same、違えば crossed", () => {
  assert.deepEqual(pushTargetOf("feat", null), { kind: "first" });
  assert.deepEqual(pushTargetOf("feat", tracking("origin", "feat")), { kind: "same", upstream: "origin/feat" });
  // 名前が同じなら、リモートは問わない
  assert.deepEqual(pushTargetOf("feat", tracking("upstream", "feat")), { kind: "same", upstream: "upstream/feat" });
  assert.deepEqual(pushTargetOf("feat", tracking("origin", "develop")), { kind: "crossed", upstream: "origin/develop", upstream_branch: "develop" });
  // 途中まで同じ名前は、違う名前
  assert.equal(pushTargetOf("feat", tracking("origin", "team/feat")).kind, "crossed");
  // リモートから消えていれば、名前が違っていても first（送るのは同じ名前）
  assert.deepEqual(pushTargetOf("feat", tracking("origin", "develop", true)), { kind: "first" });
});

test("プッシュできない理由: 公開するリモートも追いかけ先もないときだけ", () => {
  assert.equal(pushBlockedBy({ publish_remote: "origin", upstream: null }), null);
  assert.equal(pushBlockedBy({ publish_remote: null, upstream: "fork/feat" }), null);
  assert.equal(pushBlockedBy({ publish_remote: null, upstream: null }), NO_PUBLISH_REMOTE);
});

test("送ってよいか: 名前がずれていたら、見ていた追いかけ先が同じ指定だけを通す", () => {
  const crossed = pushTargetOf("feat", tracking("origin", "develop"));
  const same = pushTargetOf("feat", tracking("origin", "feat"));
  const first = pushTargetOf("feat", null);
  const pick = (to: PushDestination["to"], seen: string): PushDestination => ({ to, seen_upstream: seen });

  assert.equal(acceptsDestination(crossed, undefined), false);
  assert.equal(acceptsDestination(crossed, pick("same_name", "origin/develop")), true);
  assert.equal(acceptsDestination(crossed, pick("upstream", "origin/develop")), true);
  // 見ていた追いかけ先と違う（選んだあとで変わった）
  assert.equal(acceptsDestination(crossed, pick("same_name", "origin/main")), false);
  assert.equal(acceptsDestination(crossed, pick("upstream", "origin/main")), false);

  // ずれていなければ、指定なしと同じ名前は確かめ直さない
  for (const target of [same, first]) {
    assert.equal(acceptsDestination(target, undefined), true);
    assert.equal(acceptsDestination(target, pick("same_name", "origin/develop")), true);
    assert.equal(acceptsDestination(target, pick("upstream", "origin/develop")), false);
  }
  assert.equal(acceptsDestination(same, pick("upstream", "origin/feat")), true);
});
