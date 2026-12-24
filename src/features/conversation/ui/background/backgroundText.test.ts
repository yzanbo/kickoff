import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorkflowRunData } from "@shared/ai/workflowRun";
import { backgroundWaitLabel, countBackground, stopAgentsText, stopTaskText } from "./backgroundText";

test("裏の作業を待っている行: 返答を書き終えたときだけ、種類ごとに数と名前を出す", () => {
  const tasks = [
    { task_id: "a1", kind: "agent" as const, description: "調査" },
    { task_id: "b1", kind: "command" as const, description: "npm run dev" },
  ];
  assert.equal(backgroundWaitLabel({ tasks, replied: false }), undefined);
  assert.equal(backgroundWaitLabel({ tasks: [], replied: true }), undefined);
  assert.equal(backgroundWaitLabel(null), undefined);
  assert.equal(
    backgroundWaitLabel({ tasks, replied: true }),
    "返答は終わりました。裏で動いているサブエージェント 1 件（調査）とコマンド 1 件（npm run dev）の終わりを待っています",
  );
  const many = ["A", "B", "C", "D"].map((d, i) => ({ task_id: `a${i}`, kind: "agent" as const, description: d }));
  assert.equal(backgroundWaitLabel({ tasks: many, replied: true }), "返答は終わりました。裏で動いているサブエージェント 4 件（A・B ほか 2 件）の終わりを待っています");
  assert.deepEqual(countBackground({ tasks, replied: true }), { agents: 1, workflows: 0, commands: 1 });
  assert.deepEqual(countBackground(null), { agents: 0, workflows: 0, commands: 0 });
});

test("止める前の確かめの文: 裏の作業がなければ null。一覧の知らせがなければ一覧の行から数えたサブエージェントを使う", () => {
  const tasks = [{ task_id: "b1", kind: "command" as const, description: "npm run dev" }];
  assert.equal(stopAgentsText({ tasks: [], replied: false }, 2, "中断する"), null);
  assert.equal(stopAgentsText(null, 0, "中断する"), null);
  assert.deepEqual(stopAgentsText(null, 2, "中断する"), {
    title: "裏で動いているサブエージェント 2 件も止まります",
    message: "中断すると、いまの作業と一緒に、裏で動いているサブエージェント 2 件も止まり、サブエージェントの報告は届きません。終わるまで待つときは、キャンセルして「あとで」で送ってください。",
    confirmLabel: "中断する",
  });
  assert.equal(stopAgentsText({ tasks, replied: false }, 3, "中断する")?.title, "裏で動いているコマンド 1 件も止まります");
});

test("ワークフローは、コマンドと分けて数える。1 件だけ止める前にも、サブエージェントと同じく確かめる", () => {
  const task = (kind: "agent" | "workflow" | "command", description: string) => ({ task_id: description, kind, description });
  const state = { tasks: [task("workflow", "点検"), task("command", "npm run dev")], replied: true };
  assert.deepEqual(countBackground(state), { agents: 0, workflows: 1, commands: 1 });
  assert.equal(backgroundWaitLabel(state), "返答は終わりました。裏で動いているワークフロー 1 件（点検）とコマンド 1 件（npm run dev）の終わりを待っています");
  assert.equal(stopAgentsText(state, 0, "中断する")?.title, "裏で動いているワークフロー 1 件・コマンド 1 件も止まります");
  assert.match(stopAgentsText(state, 0, "中断する")?.message ?? "", /サブエージェントとワークフローの報告は届きません/);
  assert.equal(stopTaskText(task("workflow", "点検"))?.title, "ワークフロー「点検」を止めます");
  assert.equal(stopTaskText(task("agent", "調査"))?.title, "サブエージェント「調査」を止めます");
  assert.equal(stopTaskText(task("command", "npm run dev")), null);
});

test("ワークフローを 1 件だけ止める前の文: 続きから再開できるものだけ、「再開」で戻せると書く", () => {
  const task = { task_id: "w1", kind: "workflow" as const, description: "点検" };
  const run: WorkflowRunData = { task_id: "w1", tool_use_id: null, name: "点検", run_id: "wf_a", script: "workflows/a.js", session_id: "s1", status: "running", phase: null, agents: [], duration_ms: null };
  const says = (given?: WorkflowRunData) => /「再開」で続きから戻せます。ほかの作業/.test(stopTaskText(task, given)!.message);
  assert.deepEqual([says(run), says({ ...run, run_id: null }), says({ ...run, script: null }), says()], [true, false, false, false]);
  assert.match(stopTaskText(task)!.message, /報告は届きません。ほかの作業とチャットは止まりません。$/);
});
