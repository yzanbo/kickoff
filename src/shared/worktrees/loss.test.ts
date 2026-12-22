import assert from "node:assert/strict";
import { test } from "vitest";
import { lossGrew, lossUnknown, type Counted, type WorktreeLoss } from "./loss";

const n = (count: number): Counted => ({ ok: true, count });
const failed: Counted = { ok: false, reason: "git が失敗しました" };
const loss = (patch: Partial<WorktreeLoss> = {}): WorktreeLoss => ({ tip: "a", detached: false, changes: n(1), unpushed: n(1), only_here: n(1), has_remote: true, pushed: true, ...patch });

test("失うものが増えたか: 変更はいつも、コミットはブランチも消すときか、ブランチから外れているときだけ見る", () => {
  const cases: [string, Partial<WorktreeLoss>, Partial<WorktreeLoss>, { keep: boolean; both: boolean }][] = [
    ["同じ", {}, {}, { keep: false, both: false }],
    ["減った", {}, { changes: n(0), only_here: n(0), unpushed: n(0) }, { keep: false, both: false }],
    ["変更が増えた", {}, { changes: n(2) }, { keep: true, both: true }],
    ["ここにしかないコミットが増えた", {}, { only_here: n(2) }, { keep: false, both: true }],
    ["プッシュしていないコミットが増えた", {}, { unpushed: n(2) }, { keep: false, both: true }],
    ["同じ数で、別のコミットになった", {}, { tip: "b" }, { keep: false, both: true }],
    ["先は変わったが、失うコミットはない", {}, { tip: "b", only_here: n(0) }, { keep: false, both: false }],
    ["見せたときは数えられなかった", { changes: failed }, { changes: n(0) }, { keep: true, both: true }],
    ["ブランチから外れた", {}, { detached: true }, { keep: true, both: true }],
    ["外れたままで、コミットが増えた", { detached: true }, { detached: true, only_here: n(2) }, { keep: true, both: true }],
  ];
  for (const [name, seen, now, grew] of cases) {
    assert.deepEqual({ keep: lossGrew(loss(seen), loss(now), false), both: lossGrew(loss(seen), loss(now), true) }, grew, name);
  }
});

test("数えられなかったか: その消し方で失うものだけを見る（0 件とは取り違えない）", () => {
  assert.equal(lossUnknown(loss(), true), null);
  assert.equal(lossUnknown(loss({ changes: failed }), false), "git が失敗しました");
  assert.equal(lossUnknown(loss({ only_here: failed }), false), null);
  assert.equal(lossUnknown(loss({ only_here: failed }), true), "git が失敗しました");
  assert.equal(lossUnknown(loss({ only_here: failed, detached: true }), false), "git が失敗しました");
});
