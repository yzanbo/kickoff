// 候補のフォルダの名前を変える・作る流れ（本物の店と開閉の覚えに、偽の応答とお知らせ）: 頼む順番と、ほかと重なったときに消すもの
import assert from "node:assert/strict";
import { test, vi } from "vitest";
import type { TaskBoard } from "@shared/tasks/types";
import { makeTaskBoard } from "@shared/tasks/testing";
import { readFold, setFold } from "@/foundation/ui/hooks/useFold";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { createCandidate, renameCandidate } from "./candidateActions";
import { followCandidateFolds } from "./list/candidateFoldFollow";
import { foldKey } from "./list/foldModel";
import { currentTaskBoard, putCandidateFolder, reloadTaskBoard } from "./stores";

installMemoryStorage();

const ID = 1;
const open = (heading: string) => readFold("tasks", foldKey.heading(ID, heading));
const shut = (heading: string) => setFold("tasks", foldKey.heading(ID, heading), false);

/** 一覧を読み終え、書きかけの確かめ・コアへの頼み・お知らせを、起きた順に残す（onAsk は書きかけを聞いている間・onRequest は応答の前に起きること） */
async function start(headings: string[], { onAsk, onRequest, made = "" }: { onAsk?: () => void; onRequest?: () => void; made?: string } = {}) {
  const log: string[] = [];
  const board: TaskBoard = makeTaskBoard({ candidate_headings: headings });
  vi.stubGlobal("window", {
    kickoff: { leave: { prepare: async () => (log.push("聞く"), onAsk?.(), 7), finish: async (_id: number, how: string) => void log.push(how) } },
  });
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if ((init?.method ?? "GET") === "GET") return Response.json(board);
    log.push("頼む");
    onRequest?.();
    return Response.json({ heading: made });
  });
  const asked = answerConfirm(false);
  reloadTaskBoard(ID);
  await vi.waitFor(() => assert.deepEqual(currentTaskBoard(ID)?.candidate_headings, headings));
  return { log, titles: () => asked.map((a) => a.title) };
}

test("名前を変える: 前に同じ名前だったフォルダの「閉じた」は、頼む前に消す。応答より先に知らせで付け替えた、このフォルダの覚えは残す", async () => {
  shut("画面");
  shut("画面/奥");
  shut("下書き/中");
  const seen: (boolean | null)[] = [];
  const t = await start(["下書き", "下書き/中"], {
    made: "画面",
    onRequest: () => {
      seen.push(open("画面"), open("画面/奥"));
      followCandidateFolds({ projectId: ID, from: "下書き", to: "画面", toProjectId: ID });
    },
  });
  assert.deepEqual(await renameCandidate(ID, "folder", "下書き", "画面"), { path: "画面" });
  assert.deepEqual(seen, [null, null]);
  assert.deepEqual([open("画面"), open("画面/中")], [null, false]);
  assert.deepEqual(t.log, ["聞く", "discard", "頼む", "release"]);
});

test("名前を変える: 書きかけを聞いている間に同じ名前のフォルダができたら、書きかけも、そのフォルダの「閉じた」も消さずに断る", async () => {
  const t = await start(["甲"], {
    onAsk: () => {
      putCandidateFolder(ID, "乙");
      shut("乙");
    },
  });
  assert.equal(await renameCandidate(ID, "folder", "甲", "乙"), "taken");
  assert.equal(open("乙"), false);
  assert.deepEqual(t.log, ["聞く", "release"]);
  assert.deepEqual(t.titles(), ["同じ名前があります"]);
});

test("名前を変える: もう同じ名前があれば、書きかけを聞かずに断る", async () => {
  const t = await start(["甲", "乙"]);
  assert.equal(await renameCandidate(ID, "folder", "甲", "乙"), "taken");
  assert.deepEqual([t.log, t.titles()], [[], ["同じ名前があります"]]);
});

test("作る: 前に同じ名前だったフォルダの「閉じた」は使わない", async () => {
  shut("名称未設定フォルダ");
  await start([], { made: "名称未設定フォルダ" });
  assert.equal(await createCandidate(ID, "folder", null), "名称未設定フォルダ");
  assert.equal(open("名称未設定フォルダ"), null);
  assert.deepEqual(currentTaskBoard(ID)?.candidate_headings, ["名称未設定フォルダ"]);
});
