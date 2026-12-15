import assert from "node:assert/strict";
import { test } from "vitest";
import { makeEvent } from "@shared/chat/testing";
import { collectSubagents, isOutputLimitError, networkStoppedSubagents, subagentTypeOf, unfinishedSubagents } from "./subagents";
import { subagentReport } from "./subagentReport";

test("fork のサブエージェント: 自分の中の頭に届く起動の呼び出しへの仮の結果では完了にせず、起動した流れに結果が返るまで作業中", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "f1", name: "Agent", input: { description: "分身の作業", subagent_type: "fork" } }),
    makeEvent(2, "subagent", { task_id: "t1", tool_use_id: "f1", description: "分身の作業", subagent_type: "fork", status: "running" }),
    // Claude Code が fork の中の頭に置く仮の結果（parent = 起動した呼び出し自身）
    makeEvent(3, "tool_result", { tool_use_id: "f1", content: "Fork started — that fork is you.", is_error: false, parent: "f1" }),
    makeEvent(4, "tool_use", { id: "b1", name: "Bash", input: { command: "sleep 8" }, parent: "f1" }),
  ];
  const [running] = collectSubagents(events, {}, true);
  assert.equal(running.status, "running");
  assert.equal(running.endEventId, undefined);

  const done = [
    ...events,
    makeEvent(5, "subagent", { task_id: "t1", tool_use_id: "f1", description: "", status: "completed" }),
    makeEvent(6, "tool_result", { tool_use_id: "f1", content: "報告", is_error: false }),
  ];
  const [finished] = collectSubagents(done, {}, false);
  assert.equal(finished.status, "completed");
  assert.equal(finished.endEventId, 6);
});

test("入れ子のサブエージェントの結果は、起動したサブエージェントの流れに返ったものだけを終わりとして数える", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "outer", name: "Agent", input: { description: "外" } }),
    makeEvent(2, "tool_use", { id: "inner", name: "Agent", input: { description: "中", subagent_type: "fork" }, parent: "outer" }),
    makeEvent(3, "tool_result", { tool_use_id: "inner", content: "Fork started — that fork is you.", is_error: false, parent: "inner" }),
  ];
  assert.equal(collectSubagents(events, {}, true).find((s) => s.key === "inner")?.status, "running");
  const finished = collectSubagents([...events, makeEvent(4, "tool_result", { tool_use_id: "inner", content: "報告", is_error: false, parent: "outer" })], {}, true);
  assert.equal(finished.find((s) => s.key === "inner")?.status, "completed");
});

test("サブエージェント: 起動のときの深さの指定と、中の最初の記録・起動通知が知らせた実際に動いたモデルを拾う", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "tu1", name: "Agent", input: { description: "調査", model: "haiku", effort: "low" } }),
    makeEvent(2, "text", { text: "見ます", parent: "tu1", model: "claude-haiku-5-5-20261001" }),
    makeEvent(3, "tool_use", { id: "tu2", name: "Agent", input: { description: "指定なし" } }),
    makeEvent(4, "tool_use", { id: "tu3", name: "Agent", input: { description: "起動通知のみ" } }),
    makeEvent(5, "subagent", { task_id: "t3", tool_use_id: "tu3", description: "起動通知のみ", status: "running", model: "gpt-6.3-astra" }),
  ];
  const [named, plain, notified] = collectSubagents(events, {}, true);
  assert.deepEqual([named.model, named.runModel, named.effort], ["haiku", "claude-haiku-5-5-20261001", "low"]);
  assert.deepEqual([plain.model, plain.runModel, plain.effort], [undefined, undefined, undefined]);
  assert.deepEqual([notified.agentId, notified.runModel], ["t3", "gpt-6.3-astra"]);
});

test("サブエージェント: 呼び出し・通知・途中経過をまとめ、止まったものは中断にする", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "tu1", name: "Agent", input: { description: "レビュー A", subagent_type: "general-purpose", model: "sonnet" } }),
    makeEvent(2, "tool_use", { id: "tu2", name: "Agent", input: { description: "調査 B" } }),
    makeEvent(3, "subagent", { task_id: "t1", tool_use_id: "tu1", description: "", status: "completed", tokens: 78800 }),
    makeEvent(4, "tool_result", { tool_use_id: "tu1", content: "ok", is_error: false }),
    makeEvent(5, "tool_use", { id: "tu3", name: "Read", input: {} }),
  ];
  const running = collectSubagents(events, { tu2: { task_id: "t2", tool_use_id: "tu2", description: "調査 B", status: "running", tokens: 1200, last_tool: "Grep" } }, true);
  assert.equal(running.length, 2);
  assert.deepEqual(
    running.map((s) => [s.description, s.status, s.tokens, s.model ?? null, s.lastTool ?? null]),
    [
      ["レビュー A", "completed", 78800, "sonnet", null],
      ["調査 B", "running", 1200, null, "Grep"],
    ],
  );
  assert.equal(running[0].toolUseEventId, 1);

  const stopped = collectSubagents(events, {}, false);
  assert.equal(stopped[1].status, "stopped");
});

test("裏で動かしたサブエージェントは、起動の知らせでは完了にせず、作業が止まっていれば中断にする", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "a", name: "Agent", input: { description: "裏の作業" } }),
    makeEvent(2, "tool_result", { tool_use_id: "a", is_error: false, content: "Async agent launched successfully." }),
  ];
  assert.equal(collectSubagents(events, {}, true)[0].status, "running");
  assert.equal(collectSubagents(events, {}, false)[0].status, "stopped");
});

test("サブエージェント: SendMessage で再開した回は、作業 ID で元の行にまとめ、作業中に戻して最新の報告に置き換える", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "tu1", name: "Agent", input: { description: "調べもの" } }),
    makeEvent(2, "subagent", { task_id: "a1", tool_use_id: "tu1", description: "調べもの", status: "running" }),
    makeEvent(3, "tool_result", { tool_use_id: "tu1", is_error: false, content: "Async agent launched successfully.\nagentId: a1 (internal ID)" }),
    makeEvent(4, "subagent", { task_id: "a1", tool_use_id: "tu1", description: "", status: "completed", summary: "1 回目の報告" }),
    makeEvent(5, "tool_use", { id: "sm1", name: "SendMessage", input: { to: "a1" } }),
    makeEvent(6, "subagent", { task_id: "a1", tool_use_id: "sm1", description: "調べもの", status: "running" }),
  ];
  const resumed = collectSubagents(events, {}, true);
  assert.deepEqual(resumed.map((s) => [s.key, s.description, s.status, s.agentId, s.summary]), [["tu1", "調べもの", "running", "a1", "1 回目の報告"]]);
  // 途中経過は作業 ID で届く（呼び出し ID は SendMessage のもの）
  const withProgress = collectSubagents(events, { a1: { task_id: "a1", tool_use_id: "sm1", description: "", status: "running", tokens: 500, last_tool: "Bash" } }, true);
  assert.deepEqual([withProgress[0].tokens, withProgress[0].lastTool], [500, "Bash"]);
  const done = collectSubagents([...events, makeEvent(7, "subagent", { task_id: "a1", tool_use_id: "sm1", description: "", status: "completed", summary: "2 回目の報告" })], {}, false);
  assert.deepEqual(done.map((s) => [s.status, s.summary]), [["completed", "2 回目の報告"]]);
});

test("サブエージェントの報告: SubagentHandback の本文 → 終わりの知らせの要約の順に探す", () => {
  const base = [
    makeEvent(1, "tool_use", { id: "tu1", name: "Agent", input: { description: "調べもの" } }),
    makeEvent(2, "tool_result", { tool_use_id: "tu1", is_error: false, content: "ツールの結果の報告" }),
  ];
  const entry = (summary?: string) => ({ key: "tu1", description: "調べもの", status: "completed" as const, summary });
  assert.equal(subagentReport(entry("要約の報告"), base), "要約の報告");
  // 要約が「別の知らせで届けた」という案内なら使わない
  const pointer = "This agent's report was delivered to you as a message from \"a1\" (its SubagentHandback call).";
  assert.equal(subagentReport(entry(pointer), [makeEvent(1, "tool_use", { id: "tu1", name: "Agent", input: {} })]), undefined);
  const handbacks = [
    ...base,
    makeEvent(3, "tool_use", { id: "h1", name: "SubagentHandback", parent: "tu1", input: { message: "1 回目" } }),
    makeEvent(4, "tool_use", { id: "h2", name: "SubagentHandback", parent: "tu1", input: { message: "2 回目" } }),
  ];
  assert.equal(subagentReport(entry(pointer), handbacks), "2 回目");
  // 再開した回の報告（その回の記録の parent は再開を頼んだ SendMessage の呼び出し = aliases）も同じ行のものとして探す
  const resumed = [...handbacks, makeEvent(5, "tool_use", { id: "h3", name: "SubagentHandback", parent: "sm1", input: { message: "再開した回" } })];
  assert.equal(subagentReport({ ...entry(pointer), aliases: ["sm1"] }, resumed), "再開した回");
});

test("サブエージェント: 裏で動いているものの一覧から消えたら、報告を渡していれば完了・なければ中断にする（待つ形のものは一覧で判断しない）", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "bg1", name: "Agent", input: { description: "裏 1" } }),
    makeEvent(2, "subagent", { task_id: "a1", tool_use_id: "bg1", description: "裏 1", status: "running" }),
    makeEvent(3, "tool_result", { tool_use_id: "bg1", is_error: false, content: "Async agent launched successfully." }),
    makeEvent(4, "tool_use", { id: "h1", name: "SubagentHandback", parent: "bg1", input: { message: "報告" } }),
    makeEvent(5, "tool_use", { id: "bg2", name: "Agent", input: { description: "裏 2" } }),
    makeEvent(6, "subagent", { task_id: "a2", tool_use_id: "bg2", description: "裏 2", status: "running" }),
    makeEvent(7, "tool_result", { tool_use_id: "bg2", is_error: false, content: "Async agent launched successfully." }),
    makeEvent(8, "tool_use", { id: "fg1", name: "Agent", input: { description: "待つ形" } }),
    makeEvent(9, "subagent", { task_id: "a3", tool_use_id: "fg1", description: "待つ形", status: "running" }),
  ];
  // 一覧の知らせがなければ、作業中のまま
  assert.deepEqual(collectSubagents(events, {}, true).map((s) => s.status), ["running", "running", "running"]);
  // 一覧が空（裏の 2 件は消えた）: 報告を渡した 1 件目は完了、2 件目は中断。待つ形のものは作業中のまま
  assert.deepEqual(collectSubagents(events, {}, true, new Set()).map((s) => s.status), ["completed", "stopped", "running"]);
  // 2 件目がまだ一覧にあれば作業中
  assert.deepEqual(collectSubagents(events, {}, true, new Set(["a2"])).map((s) => s.status), ["completed", "running", "running"]);
  // Claude Code が終わった: 報告を渡したものは完了
  assert.deepEqual(collectSubagents(events, {}, false).map((s) => s.status), ["completed", "stopped", "stopped"]);
});

test("サブエージェント: API のエラー（通信の切断）で終わったものは、通信の切断で止まったとする（ほかの失敗・自分で止めたものは違う）", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "tu1", name: "Agent", input: { description: "通信", prompt: "調べて" } }),
    makeEvent(2, "subagent", { task_id: "a1", tool_use_id: "tu1", description: "通信", status: "running" }),
    makeEvent(3, "tool_use", { id: "tu2", name: "Agent", input: { description: "ほかの失敗" } }),
    makeEvent(4, "subagent", { task_id: "a2", tool_use_id: "tu2", description: "ほかの失敗", status: "running" }),
    makeEvent(5, "tool_use", { id: "tu3", name: "Agent", input: { description: "止めた" } }),
    makeEvent(6, "subagent", { task_id: "a3", tool_use_id: "tu3", description: "止めた", status: "running" }),
    makeEvent(7, "subagent", {
      task_id: "a1",
      tool_use_id: "tu1",
      description: "",
      status: "failed",
      summary: "Agent terminated early due to an API error: API Error: Connection dropped (ECONNRESET).",
    }),
    makeEvent(8, "subagent", { task_id: "a2", tool_use_id: "tu2", description: "", status: "failed", summary: "テストが通りませんでした" }),
    makeEvent(9, "subagent", { task_id: "a3", tool_use_id: "tu3", description: "", status: "stopped" }),
  ];
  const list = collectSubagents(events, {}, false);
  assert.deepEqual(list.map((s) => [s.description, s.status, s.network, s.endEventId]), [
    ["通信", "failed", true, 7],
    ["ほかの失敗", "failed", false, 8],
    ["止めた", "stopped", false, 9],
  ]);
  assert.equal(list[0].prompt, "調べて");
  assert.deepEqual(networkStoppedSubagents(events, 0).map((s) => s.agentId), ["a1"]);
  // 止まったのが sinceEventId 以前（前の実行）なら数えない
  assert.deepEqual(networkStoppedSubagents(events, 7), []);
});

test("サブエージェント: 通信の切断で親ごと終わったときに動いていたものは、通信の切断で中断。再開したら印を外す", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "tu1", name: "Agent", input: { description: "裏" } }),
    makeEvent(2, "subagent", { task_id: "a1", tool_use_id: "tu1", description: "裏", status: "running" }),
    makeEvent(3, "tool_result", { tool_use_id: "tu1", is_error: false, content: "Async agent launched successfully." }),
    makeEvent(4, "result", { status: "failed", text: "API Error: Connection error.", network: true }),
  ];
  const [stopped] = collectSubagents(events, {}, false);
  assert.deepEqual([stopped.status, stopped.network, stopped.endEventId], ["stopped", true, 4]);
  assert.deepEqual(networkStoppedSubagents(events, 3).map((s) => s.agentId), ["a1"]);
  // 以前の記録（network の印がない）でも、失敗の文で見分ける
  const legacy = [...events.slice(0, 3), makeEvent(4, "result", { status: "failed", text: "Unable to connect to API (ENOTFOUND)" })];
  assert.equal(collectSubagents(legacy, {}, false)[0].network, true);
  // 自分で止めた（中断）・通信以外の失敗なら、通信の印は付けない
  assert.equal(collectSubagents([...events.slice(0, 3), makeEvent(4, "result", { status: "cancelled" })], {}, false)[0].network, false);
  // SendMessage で再開した: 作業中に戻り、通信の印も外れる。終わったら完了
  const resumed = [
    ...events,
    makeEvent(5, "user", { text: "続けて" }),
    makeEvent(6, "tool_use", { id: "sm1", name: "SendMessage", input: { to: "a1" } }),
    makeEvent(7, "subagent", { task_id: "a1", tool_use_id: "sm1", description: "裏", status: "running" }),
  ];
  const [again] = collectSubagents(resumed, {}, true);
  assert.deepEqual([again.status, again.network, again.startEventId], ["running", undefined, 7]);
  assert.deepEqual(networkStoppedSubagents(resumed, 0), []);
});

test("サブエージェント: 実行の終わりに終わっていないものは、その実行で始めた分だけ返す（報告を渡したもの・前の実行のものは除く）", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "old", name: "Agent", input: { description: "前の実行" } }),
    makeEvent(2, "tool_result", { tool_use_id: "old", is_error: false, content: "Async agent launched" }),
    makeEvent(3, "user", { text: "いま" }),
    makeEvent(4, "tool_use", { id: "a", name: "Agent", input: { description: "タグ付け" } }),
    makeEvent(5, "tool_result", { tool_use_id: "a", is_error: false, content: "Async agent launched successfully." }),
    makeEvent(6, "tool_use", { id: "b", name: "Agent", input: { description: "音声入力" } }),
    makeEvent(7, "tool_result", { tool_use_id: "b", is_error: false, content: "Async agent launched successfully." }),
    makeEvent(8, "subagent", { task_id: "tb", tool_use_id: "b", description: "", status: "completed" }),
    makeEvent(9, "tool_use", { id: "c", name: "Agent", input: { description: "報告済み" } }),
    makeEvent(10, "tool_result", { tool_use_id: "c", is_error: false, content: "Async agent launched successfully." }),
    makeEvent(11, "tool_use", { id: "h", name: "SubagentHandback", parent: "c", input: { message: "報告" } }),
    // 「伝える」で足した発言のあとも、同じ実行の分として数える
    makeEvent(12, "user", { text: "伝えた" }),
    makeEvent(13, "tool_use", { id: "d", name: "Agent", input: { description: "待つ形" } }),
  ];
  assert.deepEqual(unfinishedSubagents(events, 3).map((s) => s.description), ["タグ付け", "待つ形"]);
  // 自分で止めた（終わりの知らせがある）ものは、作業の終わりで止まったものではない
  const stoppedByUser = [...events, makeEvent(14, "subagent", { task_id: "ta", tool_use_id: "a", description: "", status: "stopped" })];
  assert.deepEqual(unfinishedSubagents(stoppedByUser, 3).map((s) => s.description), ["待つ形"]);
});

test("サブエージェント: 最後に動いた時刻と、結果を待っているツール（中の発言・ツール・知らせで進める）", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "tu1", name: "Agent", input: { description: "調査" } }, { created_at: "2026-11-03T12:00:00Z" }),
    makeEvent(2, "subagent", { task_id: "a1", tool_use_id: "tu1", description: "調査", status: "running" }, { created_at: "2026-11-03T12:00:01Z" }),
    makeEvent(3, "text", { text: "調べます", parent: "tu1" }, { created_at: "2026-11-03T12:01:00Z" }),
    makeEvent(4, "tool_use", { id: "b1", name: "Bash", input: { command: "npm test" }, parent: "tu1" }, { created_at: "2026-11-03T12:02:00Z" }),
  ];
  const [running] = collectSubagents(events, {}, true);
  assert.deepEqual([running.lastActivityAt, running.pendingTool], ["2026-11-03T12:02:00Z", "Bash"]);
  // 結果が届いたら、待っているツールはなくなる
  const [done] = collectSubagents([...events, makeEvent(5, "tool_result", { tool_use_id: "b1", content: "ok", is_error: false, parent: "tu1" }, { created_at: "2026-11-03T12:20:00Z" })], {}, true);
  assert.deepEqual([done.lastActivityAt, done.pendingTool], ["2026-11-03T12:20:00Z", undefined]);
  // ほかのサブエージェント・メインの動きでは進めない
  const [other] = collectSubagents([...events, makeEvent(5, "text", { text: "メインの返答" }, { created_at: "2026-11-03T12:30:00Z" })], {}, true);
  assert.equal(other.lastActivityAt, "2026-11-03T12:02:00Z");
});

test("サブエージェントの報告の受け渡し: 待つ形はツールの結果で受け取り、裏で動かしたものは報告のあとに親が動いたら受け取り", () => {
  const launch = (n: number, key: string, agent: string) => [
    makeEvent(n, "tool_use", { id: key, name: "Agent", input: { description: key } }),
    makeEvent(n + 1, "tool_result", { tool_use_id: key, is_error: false, content: `Async agent launched successfully.\nagentId: ${agent}` }),
    makeEvent(n + 2, "subagent", { task_id: agent, tool_use_id: key, description: key, status: "running" }),
  ];
  // 待つ形: 結果が返れば受け取っている
  const foreground = [
    makeEvent(1, "tool_use", { id: "fg", name: "Agent", input: { description: "fg" } }),
    makeEvent(2, "tool_result", { tool_use_id: "fg", is_error: false, content: "報告です" }),
  ];
  assert.equal(collectSubagents(foreground, {}, false)[0].delivery, "received");

  // 裏で動かした: 完了の知らせのあと、親がまだ動いていなければ受け取り待ち
  const sent = [...launch(1, "bg", "a1"), makeEvent(4, "subagent", { task_id: "a1", tool_use_id: "bg", description: "", status: "completed", summary: "報告" })];
  assert.equal(collectSubagents(sent, {}, true)[0].delivery, "pending");
  // 親が動いた（返答を書いた）: 受け取った
  const received = [...sent, makeEvent(5, "text", { text: "報告を読みました" })];
  assert.equal(collectSubagents(received, {}, false)[0].delivery, "received");
  // サブエージェントの中の発言は、親の動きに数えない
  assert.equal(collectSubagents([...sent, makeEvent(5, "text", { text: "中", parent: "bg" })], {}, true)[0].delivery, "pending");
  // 親が動かないまま作業が終わった: 届いていない（親に渡し直す報告の本文も持つ）
  const lost = [...sent, makeEvent(5, "result", { status: "cancelled" })];
  const [gone] = collectSubagents(lost, {}, false);
  assert.deepEqual([gone.delivery, gone.undeliveredReport], ["lost", "報告"]);
  // 報告を渡した（SubagentHandback）あとに親が動いても受け取った
  const handback = [...launch(1, "hb", "a2"), makeEvent(4, "tool_use", { id: "h", name: "SubagentHandback", parent: "hb", input: { message: "渡した報告" } }), makeEvent(5, "tool_use", { id: "m", name: "Read", input: {} })];
  assert.equal(collectSubagents(handback, {}, true, new Set()).find((s) => s.key === "hb")?.delivery, "received");
  // 再開したら、前の回の受け渡しは数え直す
  const resumed = [...received, makeEvent(6, "tool_use", { id: "sm", name: "SendMessage", input: { to: "a1" } }), makeEvent(7, "subagent", { task_id: "a1", tool_use_id: "sm", description: "", status: "running" })];
  assert.equal(collectSubagents(resumed, {}, true)[0].delivery, undefined);
});

test("サブエージェント: 出力の上限（max_output_tokens）で止まった失敗を見分ける（通信の切断とは別）", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "tu", name: "Agent", input: { description: "長い報告" } }),
    makeEvent(2, "subagent", { task_id: "a", tool_use_id: "tu", description: "", status: "running" }),
    makeEvent(3, "subagent", {
      task_id: "a",
      tool_use_id: "tu",
      description: "",
      status: "failed",
      summary: "Agent terminated early due to an API error: API Error: Claude's response exceeded the 8192 output token maximum. (error type max_output_tokens)",
    }),
  ];
  const [s] = collectSubagents(events, {}, false);
  assert.deepEqual([s.status, s.outputLimit, s.network], ["failed", true, false]);
  assert.equal(isOutputLimitError("API Error: Connection dropped (ECONNRESET)"), false);
});

test("サブエージェント: 入れ子は起動したサブエージェントを親に持ち、子孫の動きで祖先も動いているとみなす", () => {
  const at = (min: number) => `2026-11-05T12:${String(min).padStart(2, "0")}:00Z`;
  const events = [
    makeEvent(1, "tool_use", { id: "tu1", name: "Agent", input: { description: "調査" } }, { created_at: at(0) }),
    makeEvent(2, "tool_use", { id: "tu2", name: "Agent", input: { description: "洗い出し" }, parent: "tu1" }, { created_at: at(1) }),
    makeEvent(3, "tool_use", { id: "tu3", name: "Agent", input: { description: "孫" }, parent: "tu2" }, { created_at: at(2) }),
    makeEvent(4, "tool_use", { id: "b1", name: "Bash", input: { command: "grep" }, parent: "tu3" }, { created_at: at(9) }),
  ];
  const [outer, child, grandchild] = collectSubagents(events, {}, true);
  assert.deepEqual([outer.parentKey, child.parentKey, grandchild.parentKey], [undefined, "tu1", "tu2"]);
  // 孫の動き（9 分）が、子と親にも伝わる。待っているツールは、それぞれが待っているもの
  assert.deepEqual([outer.lastActivityAt, child.lastActivityAt, grandchild.lastActivityAt], [at(9), at(9), at(9)]);
  assert.deepEqual([outer.pendingTool, child.pendingTool, grandchild.pendingTool], ["Agent", "Agent", "Bash"]);
  assert.deepEqual([outer.startedAt, child.startedAt, grandchild.startedAt], [at(0), at(1), at(2)]);
});

test("サブエージェント: SendMessage で再開した回の記録（parent が SendMessage の ID）も元の行のものとして数える", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "tu1", name: "Agent", input: { description: "調べもの" } }, { created_at: "2026-11-05T12:00:00Z" }),
    makeEvent(2, "subagent", { task_id: "a1", tool_use_id: "tu1", description: "調べもの", status: "running" }, { created_at: "2026-11-05T12:00:01Z" }),
    makeEvent(3, "subagent", { task_id: "a1", tool_use_id: "tu1", description: "", status: "completed" }, { created_at: "2026-11-05T12:05:00Z" }),
    makeEvent(4, "tool_use", { id: "sm1", name: "SendMessage", input: { to: "a1" } }, { created_at: "2026-11-05T12:10:00Z" }),
    makeEvent(5, "subagent", { task_id: "a1", tool_use_id: "sm1", description: "調べもの", status: "running" }, { created_at: "2026-11-05T12:10:01Z" }),
    makeEvent(6, "tool_use", { id: "b1", name: "Bash", input: { command: "npm test" }, parent: "sm1" }, { created_at: "2026-11-05T12:11:00Z" }),
    makeEvent(7, "tool_use", { id: "tu2", name: "Agent", input: { description: "子" }, parent: "sm1" }, { created_at: "2026-11-05T12:12:00Z" }),
  ];
  const [entry, child] = collectSubagents(events, {}, true);
  assert.deepEqual(entry.aliases, ["sm1"]);
  assert.equal(entry.lastActivityAt, "2026-11-05T12:12:00Z");
  assert.equal(child.parentKey, "tu1");
  // 初めに起動した時刻は変わらず、再開したら止まった時刻を外す
  assert.deepEqual([entry.startedAt, entry.endedAt], ["2026-11-05T12:00:00Z", undefined]);
});

test("前の作業で結果のないまま止まった Agent の行は、次の作業中（busy = true）でも stopped", () => {
  const at = (min: number) => `2026-11-16T09:${String(min).padStart(2, "0")}:00Z`;
  const events = [
    makeEvent(1, "user", { text: "0023 の残りを" }, { created_at: at(0) }),
    makeEvent(2, "tool_use", { id: "old", name: "Agent", input: { description: "0023 の残りを実装する" } }, { created_at: at(1) }),
    makeEvent(3, "subagent", { task_id: "a-old", tool_use_id: "old", description: "0023 の残りを実装する", status: "running" }, { created_at: at(1) }),
    makeEvent(4, "tool_use", { id: "hb", name: "Agent", input: { description: "報告済み" } }, { created_at: at(2) }),
    makeEvent(5, "tool_result", { tool_use_id: "hb", is_error: false, content: "Async agent launched successfully.\nagentId: a-hb" }, { created_at: at(2) }),
    makeEvent(6, "tool_use", { id: "h", name: "SubagentHandback", parent: "hb", input: { message: "渡した報告" } }, { created_at: at(3) }),
    // アプリの終了で作業が終わった（Agent の結果も終わりの知らせもない）
    makeEvent(7, "result", { status: "failed", text: "アプリの終了により中断しました。" }, { created_at: at(5) }),
    makeEvent(8, "user", { text: "次の作業" }, { created_at: at(30) }),
    makeEvent(9, "tool_use", { id: "now", name: "Agent", input: { description: "いまの作業" } }, { created_at: at(31) }),
  ];
  const rows = collectSubagents(events, {}, true);
  const byKey = (key: string) => rows.find((s) => s.key === key)!;
  // 前の作業の行は、終わりの記録の時点で止まった（止まった記録の ID は付けない）
  assert.deepEqual([byKey("old").status, byKey("old").endEventId, byKey("old").endedAt], ["stopped", undefined, at(5)]);
  // 報告を渡していれば完了（親が動かないまま終わったので届いていない）
  assert.deepEqual([byKey("hb").status, byKey("hb").delivery, byKey("hb").undeliveredReport], ["completed", "lost", "渡した報告"]);
  // いまの作業のサブエージェント（まだ終わりの記録がない）は作業中のまま
  assert.deepEqual([byKey("now").status, byKey("now").endedAt], ["running", undefined]);
  // 作業の終わりのお知らせ・起動したときの再開の確かめが数えるもの（その作業で始めた、終わりの知らせのないもの）は変わらない
  assert.deepEqual(unfinishedSubagents(events.slice(0, 7), 0).map((s) => s.key), ["old"]);
  assert.deepEqual(unfinishedSubagents(events, 7).map((s) => s.key), ["now"]);
  assert.deepEqual(networkStoppedSubagents(events, 0), []);
  // SendMessage で再開したら、始まり直す
  const resumed = [
    ...events,
    makeEvent(10, "tool_use", { id: "sm", name: "SendMessage", input: { to: "a-old" } }, { created_at: at(32) }),
    makeEvent(11, "subagent", { task_id: "a-old", tool_use_id: "sm", description: "0023 の残りを実装する", status: "running" }, { created_at: at(32) }),
  ];
  const again = collectSubagents(resumed, {}, true).find((s) => s.key === "old")!;
  assert.deepEqual([again.status, again.startEventId, again.endedAt], ["running", 11, undefined]);
});

test("通信の切断で親ごと終わったときに動いていたものは、次の作業中でも通信の切断で止まったまま", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "tu1", name: "Agent", input: { description: "裏" } }),
    makeEvent(2, "subagent", { task_id: "a1", tool_use_id: "tu1", description: "裏", status: "running" }),
    makeEvent(3, "result", { status: "failed", text: "API Error: Connection error.", network: true }),
    makeEvent(4, "user", { text: "続けて" }),
  ];
  const [stopped] = collectSubagents(events, {}, true);
  assert.deepEqual([stopped.status, stopped.network, stopped.endEventId], ["stopped", true, 3]);
  assert.deepEqual(networkStoppedSubagents(events, 0).map((s) => s.agentId), ["a1"]);
  assert.deepEqual(unfinishedSubagents(events, 0), []);
});

test("サブエージェント: 止まった時刻は、ツールの結果・終わりの知らせ・通信で親が失敗した結果", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "tu1", name: "Agent", input: { description: "A" } }, { created_at: "2026-11-05T12:00:00Z" }),
    makeEvent(2, "tool_result", { tool_use_id: "tu1", content: "ok", is_error: false }, { created_at: "2026-11-05T12:03:00Z" }),
    makeEvent(3, "tool_use", { id: "tu2", name: "Agent", input: { description: "B" } }, { created_at: "2026-11-05T12:04:00Z" }),
    makeEvent(4, "result", { status: "failed", text: "API Error: Connection error.", network: true }, { created_at: "2026-11-05T12:06:00Z" }),
  ];
  const [a, b] = collectSubagents(events, {}, false);
  assert.deepEqual([a.endedAt, b.endedAt], ["2026-11-05T12:03:00Z", "2026-11-05T12:06:00Z"]);
});

test("サブエージェントの種類とモデル空白: 種類未指定は general-purpose、空白モデルは runModel に載せない", () => {
  assert.deepEqual([subagentTypeOf({ subagentType: "Explore" }), subagentTypeOf({})], ["Explore", "general-purpose"]);
  const rows = collectSubagents([makeEvent(1, "tool_use", { id: "tu", name: "Agent", input: {} }), makeEvent(2, "subagent", { task_id: "t", tool_use_id: "tu", description: "d", status: "running", model: "   " }), makeEvent(3, "text", { text: "a", parent: "tu", model: " \t " })], {}, true);
  assert.equal(rows[0].runModel, undefined);
});
