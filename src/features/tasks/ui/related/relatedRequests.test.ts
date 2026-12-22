// 宛先と、タスクを消すときに閉じる別ウィンドウの行き先
import assert from "node:assert/strict";
import { test } from "vitest";
import { popoutKinds, popoutPath } from "@/foundation/ui/navigation/popout";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { taskRelatedPopout, taskRelatedTabPopout } from "@/features/tasks/ui/popoutKinds";
import { relatedAddress, tabWindowAddress, projectWindowHeads, taskWindowHeads } from "./relatedRequests";

test("宛先: タスクごと・外に出したタブごとに違う（番号のつながりで取り違えない）", () => {
  const places = [relatedAddress({ projectId: 1, number: 34 }), relatedAddress({ projectId: 13, number: 4 }), tabWindowAddress({ projectId: 1, number: 34, id: "a" }), tabWindowAddress({ projectId: 1, number: 34, id: "b" })];
  assert.equal(new Set(places).size, places.length);
});

test("taskWindowHeads: そのタスクの関連ウィンドウの行き先と、外に出したタブの行き先の id の手前まで", () => {
  useTestContributions([popoutKinds.item(taskRelatedPopout), popoutKinds.item(taskRelatedTabPopout)]);
  const [related, tab] = taskWindowHeads({ projectId: 1, number: 1 });
  assert.equal(related, popoutPath({ kind: "taskRelated", projectId: 1, number: 1 }));
  // メインプロセスは「頭のあとに & が続くもの」を選ぶ（isRouteUnder）
  assert.ok(popoutPath({ kind: "taskRelatedTab", projectId: 1, number: 1, id: "x-1" }).startsWith(`${tab}&`));
  assert.ok(!popoutPath({ kind: "taskRelatedTab", projectId: 1, number: 12, id: "x-1" }).startsWith(`${tab}&`));
});

test("projectWindowHeads: そのプロジェクトのどのタスクのウィンドウも選び、番号のつながるほかのプロジェクトは選ばない", () => {
  useTestContributions([popoutKinds.item(taskRelatedPopout), popoutKinds.item(taskRelatedTabPopout)]);
  const under = (path: string) => projectWindowHeads(1).some((head) => path.startsWith(`${head}&`));
  assert.ok(under(popoutPath({ kind: "taskRelated", projectId: 1, number: 34 })));
  assert.ok(under(popoutPath({ kind: "taskRelatedTab", projectId: 1, number: 7, id: "x" })));
  assert.ok(!under(popoutPath({ kind: "taskRelated", projectId: 12, number: 34 })));
});
