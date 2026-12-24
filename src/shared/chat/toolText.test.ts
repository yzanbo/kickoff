import assert from "node:assert/strict";
import { test } from "vitest";
import { createToolText, describeUnknownInput, visibleToolResult } from "./toolText";
import type { ToolCallText } from "./toolSummary";

// Claude Code のツールと、表にない MCP・知らないツール（Kickoff のツールの表は src/app/shared/aiToolViews.test.ts）
const { describeApprovalInput, describeTool, describeToolInput, summarizeTools, toolLabel } = createToolText([]);
let calls = 0;
const call = (name: string, input: object = {}): ToolCallText => ({ name, input, id: ++calls });

test("ToDo のツール: 追加・更新・一覧・確認を文にする", () => {
  assert.equal(describeTool("TaskCreate", { subject: "確認 1", description: "動作確認用タスク 1" }), "ToDo を追加: 確認 1");
  assert.equal(describeTool("TaskUpdate", { taskId: "1", status: "completed" }), "ToDo を更新: #1 → 完了");
  assert.equal(describeTool("TaskUpdate", { taskId: "2", status: "in_progress" }), "ToDo を更新: #2 → 作業中");
  assert.equal(describeTool("TaskUpdate", { taskId: "3", status: "deleted" }), "ToDo を更新: #3 → 削除");
  assert.equal(describeTool("TaskUpdate", { taskId: "4", status: "pending", subject: "新しい名前" }), "ToDo を更新: #4 → 未着手（名前: 新しい名前）");
  assert.equal(describeTool("TaskUpdate", { taskId: "5", description: "…", addBlockedBy: ["1", "2"] }), "ToDo を更新: #5（説明を変更・#1・#2 の後）");
  assert.equal(describeTool("TaskList", {}), "ToDo の一覧");
  assert.equal(describeTool("TaskGet", { taskId: "7" }), "ToDo を確認: #7");
  assert.equal(
    describeTool("TodoWrite", {
      todos: [
        { content: "a", status: "completed" },
        { content: "b", status: "in_progress" },
        { content: "c", status: "pending" },
        { content: "d", status: "failed" },
        { content: "e", status: "cancelled" },
      ],
    }),
    "ToDo: 5件（完了 1・作業中 1・できなかった 1・取りやめ 1）",
  );
  assert.equal(
    describeTool("Run update_steps", {
      steps: [
        { title: "a", status: "done" },
        { title: "b", status: "in_progress" },
        { title: "c", status: "failed" },
        { title: "d", status: "skipped" },
      ],
    }),
    "ToDo: 4件（完了 1・作業中 1・できなかった 1・取りやめ 1）",
  );
  assert.equal(describeTool("update_todo", { todos: "- [x] a\n- [-] b\n- [~] c\n- [/] d" }), "ToDo: 4件（完了 1）");
  assert.equal(
    describeTool("Update TODOs: 作業計画", {
      todos: [
        { id: "1", content: "a", status: "completed" },
        { id: "2", content: "b", status: "cancelled" },
      ],
      merge: false,
    }),
    "ToDo: 2件（完了 1・取りやめ 1）",
  );
  assert.equal(
    describeTool("Update TODOs: 作業計画", {
      todos: [
        { id: "1", content: "a", status: "completed" },
        { id: "2", content: "b", status: "completed" },
        { id: "3", content: "c", status: "in_progress" },
      ],
      merge: true,
    }),
    "ToDo: 3件を更新（完了 2・作業中 1）",
  );
  // rawInput.todos がない Cursor の行はタイトルの後半を表示し、Update TODOs だけのときは ToDo のみにする
  assert.equal(describeTool("Update TODOs: 2 items", { description: "Update TODOs: 2 items" }), "ToDo: 2 items");
  assert.equal(describeTool("Update TODOs", { description: "Update TODOs" }), "ToDo");
  assert.equal(describeTool("Update TODOsSomething", {}), "Update TODOsSomething");
});

test("ツール検索・スキル・計画・質問・Web・メッセージ", () => {
  assert.equal(describeTool("ToolSearch", { query: "select:TaskCreate,TaskUpdate", max_results: 2 }), "ツール検索: TaskCreate, TaskUpdate");
  assert.equal(describeTool("ToolSearch", { query: "notebook jupyter" }), "ツール検索: notebook jupyter");
  assert.equal(describeTool("Skill", { skill: "code-review", args: "high" }), "スキル: code-review high");
  assert.equal(describeTool("ExitPlanMode", { plan: "# 計画の見出し\n\n1. やること" }), "計画を提示: 計画の見出し");
  assert.equal(describeTool("WebFetch", { url: "https://example.com", prompt: "要約して" }), "ページを取得: https://example.com");
  assert.equal(describeTool("WebSearch", { query: "Electron" }), "Web 検索: Electron");
  assert.equal(describeTool("AskUserQuestion", { questions: [{ question: "どれにしますか？" }, { question: "いつ？" }] }), "質問: どれにしますか？（ほか 1 件）");
  assert.equal(describeTool("SendMessage", { to: "agent-1", message: "続けて" }), "メッセージ: agent-1: 続けて");
  assert.equal(describeTool("TaskStop", { task_id: "b1" }), "作業を停止: b1");
  assert.equal(describeTool("NotebookEdit", { notebook_path: "/a/n.ipynb", cell_id: "c3", new_source: "x" }), "編集: /a/n.ipynb（セル c3）");
  assert.equal(describeTool("Grep", { pattern: "useState", path: "/repo/src" }), "検索: useState（/repo/src）");
});

test("ファイル・コマンド・サブエージェントは今までどおり", () => {
  assert.equal(describeToolInput("Bash", { command: "npm test", description: "テスト" }), "npm test");
  assert.equal(describeToolInput("Read", { file_path: "/repo/a.ts" }), "/repo/a.ts");
  assert.equal(describeToolInput("Edit", { file_path: "/repo/a.ts", old_string: "a", new_string: "b" }), "/repo/a.ts");
  assert.equal(describeToolInput("Agent", { description: "調べる", subagent_type: "Explore", prompt: "…" }), "調べる（Explore）");
  assert.equal(toolLabel("Read"), "読む");
});

test("MCP のツール: 表になければサーバーの名前とツールの名前", () => {
  assert.equal(describeTool("mcp__github__get_issue", { owner: "me", number: 3 }), "github: get_issue owner: me、number: 3");
});

test("知らないツール: JSON ではなく key: value を短く並べる（長い値・配列・入れ子は省く）", () => {
  assert.equal(describeTool("Mystery", { a: "x", n: 2, flag: true, empty: "", none: null }), "Mystery: a: x、n: 2、flag: true");
  assert.equal(describeUnknownInput({ text: "あ".repeat(50), list: [1, 2, 3], obj: { k: 1 } }), `text: ${"あ".repeat(40)}…、list: 3件、obj: {…}`);
  assert.equal(describeUnknownInput({ a: 1, b: 2, c: 3, d: 4, e: 5 }), "a: 1、b: 2、c: 3、d: 4 …");
  assert.equal(describeUnknownInput({ s: "1 行目\n2 行目" }), "s: 1 行目 2 行目");
  assert.equal(describeTool("Mystery", {}), "Mystery");
  // 知らないツールでも、ファイル・URL などがあればそれを出す
  assert.equal(describeToolInput("Mystery", { file_path: "/a/b.ts", x: 1 }), "/a/b.ts");
});

test("承認カード: 計画の提示は全文、ほかは 1 行と同じ", () => {
  assert.equal(describeApprovalInput("ExitPlanMode", { plan: "# 計画\n\n1. やる" }), "# 計画\n\n1. やる");
  assert.equal(describeApprovalInput("Bash", { command: "rm -rf dist" }), "rm -rf dist");
});

test("承認カード: ほかの AI の承認は、変えるファイル・書き込むフォルダを全部と、Copilot の差分を出す", () => {
  assert.equal(describeApprovalInput("Write", { file_path: "/r/a.ts", files: ["/r/a.ts", "/r/b.ts"] }), "/r/a.ts\n/r/b.ts");
  assert.equal(describeApprovalInput("Write", { file_path: "/r", folders: ["/r", "/s"] }), "/r\n/s");
  assert.equal(describeApprovalInput("Edit", { file_path: "/r/a.ts", diff: "@@ -1 +1 @@\n-a\n+b\n" }), "/r/a.ts\n@@ -1 +1 @@\n-a\n+b");
});

test("ツールの結果: ツール検索の [tool_reference] は出さない", () => {
  assert.equal(visibleToolResult("[tool_reference]\n[tool_reference]"), "");
  assert.equal(visibleToolResult("Task #1 created successfully: 確認 1"), "Task #1 created successfully: 確認 1");
  assert.equal(visibleToolResult("見つかった\n[tool_reference]"), "見つかった");
});

test("ツールのまとまりの要約: 編集・読み取りはファイルの数、それ以外は回数で 1 文にする", () => {
  assert.equal(
    summarizeTools([call("Bash"), call("Bash"), call("Bash"), call("Bash"), call("TodoWrite"), call("WebFetch"), call("ToolSearch"), call("AskUserQuestion")]),
    "4個のコマンドを実行、1件のページを取得、ToDo を1件更新、ツールを1回検索 および 1件の質問",
  );
  // 同じファイルを何度編集しても 1 個と数える
  assert.equal(
    summarizeTools([call("Edit", { file_path: "a.ts" }), call("Edit", { file_path: "a.ts" }), call("Write", { file_path: "b.ts" }), call("Read", { file_path: "a.ts" }), call("Grep"), call("Glob")]),
    "2個のファイルを編集、1個のファイルを読み取り および 2回検索",
  );
  assert.equal(summarizeTools([call("Agent"), call("Agent")]), "サブエージェントを2件起動");
  assert.equal(summarizeTools([]), "");
});

test("ツールのまとまりの要約: ToDo・ツール検索・スキル・ページの取得などを種類ごとに数え、分類できないものだけ「その他」", () => {
  assert.equal(summarizeTools([call("TaskUpdate"), call("Run update_steps"), call("update_todo"), call("Update TODOs: x")]), "ToDo を4件更新");
  assert.equal(summarizeTools([call("ToolSearch"), call("TaskCreate"), call("TaskCreate"), call("ToolSearch")]), "ToDo を2件追加 および ツールを2回検索");
  assert.equal(summarizeTools([call("Skill"), call("WebFetch"), call("WebFetch")]), "2件のページを取得 および スキルを1回使用");
  assert.equal(summarizeTools([call("TaskList"), call("TaskGet")]), "ToDo を2回確認");
  assert.equal(summarizeTools([call("TaskStop"), call("TaskOutput"), call("ExitPlanMode")]), "作業の様子を1回確認、作業を1件停止 および 計画を1回提示");
  assert.equal(summarizeTools([call("mcp__github__get_issue"), call("Mystery"), call("Mystery")]), "MCP のツールを1回使用 および その他のツールを2回使用");
  // Kickoff のツール（kickoff_chat・kickoff_browser・kickoff_db）は MCP と分けて数える
  assert.equal(summarizeTools([call("mcp__kickoff_browser__browser_read"), call("mcp__kickoff_chat__notify_user"), call("mcp__github__get_issue")]), "Kickoff を2回使用 および MCP のツールを1回使用");
});

test("ワークフロー: 名前（なければスクリプトの meta・ファイル名）を出し、承認ではスクリプトの全文を見せる。その他には数えない", () => {
  const script = 'export const meta = {\n  name: "review-all",\n  description: "点検",\n};\nawait agent("点検して");';
  assert.equal(describeTool("Workflow", { name: "点検" }), "ワークフロー: 点検");
  assert.equal(describeTool("Workflow", { script }), "ワークフロー: review-all");
  assert.equal(describeTool("Workflow", { scriptPath: "/x/workflows/scripts/review.js", resumeFromRunId: "wf_1" }), "ワークフロー: review.js（続きから再開）");
  assert.equal(describeApprovalInput("Workflow", { script }), `review-all\n${script}`);
  assert.equal(summarizeTools([call("Workflow", { name: "点検" })]), "ワークフローを1件起動");
});
