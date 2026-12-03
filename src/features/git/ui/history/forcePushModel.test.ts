import assert from "node:assert/strict";
import { test } from "vitest";
import type { GitRefs } from "@shared/git/types";
import { forcePushMessage, isDiverged, lostText, reflectLabel } from "./forcePushModel";

test("分かれたか: 追いかけ先があり、進みと遅れの両方があるときだけ", () => {
  assert.equal(isDiverged({ upstream: "origin/main", ahead: 1, behind: 2 }), true);
  assert.equal(isDiverged({ upstream: "origin/main", ahead: 1, behind: 0 }), false);
  assert.equal(isDiverged({ upstream: "origin/main", ahead: 0, behind: 3 }), false);
  assert.equal(isDiverged({ upstream: null, ahead: 1, behind: 1 }), false);
  assert.equal(isDiverged(undefined), false);
});

test("反映するチェックの文: GitHub のリモートは「GitHub」、ほかはリモートの名前（「/」を含む名前は長い方から当てる）", () => {
  const refs = (remotes: { name: string; github: boolean }[]): GitRefs => ({ branches: [], remotes: remotes.map((r) => ({ ...r, branches: [] })), tags: [], stashes: [] });
  assert.equal(reflectLabel("origin/main", refs([{ name: "origin", github: true }])), "GitHub にも反映する（強制プッシュ）");
  assert.equal(reflectLabel("origin/main", refs([{ name: "origin", github: false }])), "「origin」にも反映する（強制プッシュ）");
  assert.equal(reflectLabel("team/x/main", refs([{ name: "team", github: true }, { name: "team/x", github: false }])), "「team/x」にも反映する（強制プッシュ）");
  assert.equal(reflectLabel("upstream/dev", undefined), "「upstream」にも反映する（強制プッシュ）");
});

test("消えるコミットの文: なければそう書き、並べきれない分は数で", () => {
  assert.equal(lostText({ lost: 0, lost_commits: [] }), "リモートから消えるコミットはありません。");
  assert.equal(
    lostText({ lost: 3, lost_commits: [{ hash: "1234567890", subject: "直す" }] }),
    "リモートから消える（どのリモートのブランチからもたどれなくなる）コミット: 3 件\n・1234567 直す\nほか 2 件",
  );
  const message = forcePushMessage("main", "origin/main", { lost: 0, lost_commits: [] });
  assert.match(message, /^「origin\/main」を、手元の「main」で上書きします/);
  assert.match(message, /上書きせずに取りやめます。$/);
});
