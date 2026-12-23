import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { TASK_PHASES, TASK_TURNS } from "@shared/chat/chatTask";

/** 型では守れない色の書き忘れを見つける（書き忘れると、列の見出しやチップが黙って灰色・色なしになる） */
const css = readFileSync(new URL("./ChatTaskState.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** --task-color を決めている規則のセレクタ */
const colored = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter((m) => /--task-color:/.test(m[2]))
  .map((m) => m[1])
  .join(",");

test("タスクの状態の色: ボードの列は大グループの全部に、状態のチップは誰の番の全部に色がある", () => {
  assert.deepEqual(
    TASK_PHASES.filter((phase) => !colored.includes(`.chat-task-tone[data-task-phase="${phase}"]`)),
    [],
  );
  assert.deepEqual(
    TASK_TURNS.filter((turn) => !colored.includes(`.chat-task-state[data-task-turn="${turn}"]`)),
    [],
  );
});
