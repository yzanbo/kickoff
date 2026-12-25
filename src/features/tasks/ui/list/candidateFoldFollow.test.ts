import assert from "node:assert/strict";
import { test } from "vitest";
import { readFold, setFold } from "@/foundation/ui/hooks/useFold";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { followCandidateFolds, forgetCandidateFolds } from "./candidateFoldFollow";
import { foldKey } from "./foldModel";

installMemoryStorage();

const key = (heading: string, projectId = 1) => foldKey.heading(projectId, heading);
const open = (heading: string, projectId?: number) => readFold("tasks", key(heading, projectId));

test("名前を変える前に行き先の古い覚えを消すと、開閉を触っていないフォルダは開いたまま。閉じてあったフォルダは閉じたまま付いていく", () => {
  // 前に「画面」「画面/奥」だったフォルダは、もうない
  for (const heading of ["画面", "画面/奥", "画面案"]) setFold("tasks", key(heading), false);
  setFold("tasks", key("画面", 2), false);
  setFold("tasks", key("下書き/中"), false);

  forgetCandidateFolds(1, "画面");
  followCandidateFolds({ projectId: 1, from: "下書き", to: "画面", toProjectId: 1 });
  assert.deepEqual([open("画面"), open("画面/奥"), open("画面/中")], [null, null, false]);
  assert.deepEqual([open("画面案"), open("画面", 2)], [false, false]);

  // ほかのウィンドウにも同じ知らせが届く。もう一度呼んでも変わらない
  followCandidateFolds({ projectId: 1, from: "下書き", to: "画面", toProjectId: 1 });
  assert.equal(open("画面/中"), false);
});
