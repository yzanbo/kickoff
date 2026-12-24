import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskIndexEntry } from "@shared/tasks/types";
import { aiTaskRequest, paletteTaskRows, taskRequest, taskRequestMove } from "./taskPaletteModel";

const entry = (project_id: number, number: number, name: string, state: TaskIndexEntry["state"] = "spec_writing"): TaskIndexEntry => ({ project_id, number, name, state });

test("paletteTaskRows: 番号の 2 つの書き方・番号つきの名前・フォルダの名前をほかの言い方にし、行の名前は番号つき", () => {
  const [row] = paletteTaskRows([entry(1, 63, "ログインを直す", "implementing")], () => true, 1);
  assert.deepEqual(row, {
    key: "task-1-63",
    projectId: 1,
    number: 63,
    text: "ログインを直す",
    aliases: ["0063", "63", "0063 ログインを直す", "0063_ログインを直す"],
    label: "0063 ログインを直す",
    state: "implementing",
    exactFirst: true,
  });
});

test("paletteTaskRows: このウィンドウのプロジェクトのタスクを先に並べて印を付け、消したプロジェクトのタスクは出さない", () => {
  const entries = [entry(1, 63, "よその 63"), entry(2, 1, "いまの 1"), entry(2, 63, "いまの 63"), entry(9, 63, "消したプロジェクト")];
  const rows = paletteTaskRows(entries, (id) => id !== 9, 2);
  assert.deepEqual(
    rows.map((r) => [r.key, r.exactFirst]),
    [
      ["task-2-1", true],
      ["task-2-63", true],
      ["task-1-63", false],
    ],
  );
  // ウィンドウのプロジェクトがない（全プロジェクトの画面）ときは、どれも印なしで届いた順
  assert.deepEqual(
    paletteTaskRows(entries, (id) => id !== 9, undefined).map((r) => [r.key, r.exactFirst]),
    [
      ["task-1-63", false],
      ["task-2-1", false],
      ["task-2-63", false],
    ],
  );
});

test("「タスク」の画面で開く頼み: 利用者なら開き、AI なら見せるだけ（「✓」を消すのは利用者が開いたときだけ）。知らせの「開く」がいくつもあれば一覧", () => {
  assert.deepEqual(taskRequest(63, "user"), { kind: "task", number: 63, by: "user" });
  assert.deepEqual(aiTaskRequest({ number: 63 }), { kind: "task", number: 63, by: "ai" });
  assert.deepEqual(taskRequestMove(taskRequest(63, "user")), { to: "open", number: 63 });
  assert.deepEqual(taskRequestMove(aiTaskRequest({ number: 63 })), { to: "reveal", number: 63 });
  assert.deepEqual(taskRequestMove({ kind: "taskList" }), { to: "list" });
  assert.equal(taskRequestMove({ kind: "workplace" }), null, "ほかの画面への頼みは受けない");
});
