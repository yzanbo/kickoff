import assert from "node:assert/strict";
import { test } from "vitest";
import { followRequestStep, type FollowedRequest } from "./followRequest";
import type { ToolViewOpenRequest } from "./toolViewRequest";

const requestIn = (worktree: string | undefined) => ({ kind: "file", path: "a.ts", worktree }) as unknown as ToolViewOpenRequest;

/** 覚えた作業場所を順に替えて、したことを並べる */
function acts(request: ToolViewOpenRequest | undefined, followings: readonly (string | undefined)[]): string[] {
  let before: FollowedRequest | null = null;
  return followings.map((following) => {
    const { act, followed } = followRequestStep(request, following, before);
    before = followed;
    return act;
  });
}

test("頼みの作業場所へは 1 回だけ切り替え、着いたら渡せるのを待つ", () => {
  assert.deepEqual(acts(requestIn("/wt/a"), [undefined, "/wt/a", "/wt/a"]), ["switch", "none", "none"]);
  assert.deepEqual(acts(requestIn(undefined), ["/wt/a", undefined]), ["switch", "none"], "本体への頼み");
  assert.deepEqual(acts(requestIn("/wt/a"), ["/wt/a", "/wt/a"]), ["stay", "none"], "もうその作業場所");
  assert.deepEqual(acts(undefined, ["/wt/a"]), ["none"]);
});

test("切り替えをやめた・別の作業場所を開いたら、頼みを捨てる（あとで勝手に切り替えない）", () => {
  assert.deepEqual(acts(requestIn("/wt/a"), [undefined, "/wt/a", undefined]), ["switch", "none", "drop"]);
  assert.deepEqual(acts(requestIn("/wt/a"), ["/wt/a", "/wt/b"]), ["stay", "drop"]);
  assert.deepEqual(acts(requestIn(undefined), ["/wt/a", undefined, "/wt/a"]), ["switch", "none", "drop"]);
});

test("替わる前にもう一度聞かれても捨てない。新しい頼みは、前の頼みと関係なく切り替える", () => {
  assert.deepEqual(acts(requestIn("/wt/a"), [undefined, undefined, "/wt/a"]), ["switch", "switch", "none"]);
  const before = followRequestStep(requestIn("/wt/a"), "/wt/a", null).followed;
  assert.equal(followRequestStep(requestIn("/wt/b"), "/wt/a", before).act, "switch");
});
