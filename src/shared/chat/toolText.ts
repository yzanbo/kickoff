// ツールの呼び出しを人が読める文にする（タイムラインのツールの行・実行中の表示・承認カードで共通）。
// Claude Code のツールは @shared/ai/claudeTools の表、Kickoff のツールは各機能の表（AiToolView。束ねは src/app/shared/aiToolViews.ts）を受けて引く
import { claudeToolLabel, isSubagentTool } from "@shared/ai/claudeTools";
import { aiToolId, type AiToolView } from "@shared/foundation/aiToolView";
import { isCreateChatTool } from "./aiCreateChat";
import { summarizeTools, type ToolCallText } from "./toolSummary";
import { parseChecklistTodos, TODO_STATUS_LABELS, todoStatusOf, type TodoStatus } from "@shared/ai/todoStatus";

type Input = Record<string, unknown>;

export interface ToolText {
  /** 表示名（表にない MCP のツールはサーバーの名前） */
  toolLabel(name: string): string;
  /** 表示名と入力をつないだ 1 文（「ToDo を追加: 確認 1」。実行中のまとまりの見出しに出す） */
  describeTool(name: string, input: Input): string;
  /** 入力の 1 行（ツール名は含めない） */
  describeToolInput(name: string, input: Input): string;
  /** 承認カードに出す入力（計画の提示は計画の全文。ほかは describeToolInput と同じ） */
  describeApprovalInput(name: string, input: Input): string;
  /** まとまりで何をしたかを 1 文にする（「2個のファイルを編集 および 3個のコマンドを実行」） */
  summarizeTools(calls: readonly ToolCallText[]): string;
}

const str = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");

/** 1 行目だけを max 文字までにする */
export function clip(text: string, max = 60): string {
  const line = text.trim().split("\n")[0] ?? "";
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

const joinLabel = (label: string, arg: string) => (arg ? `${label}: ${arg}` : label);

/** `mcp__サーバー__ツール` を分ける（MCP のツールでなければ null） */
function splitMcp(name: string): { server: string; tool: string } | null {
  const m = /^mcp__(.+?)__(.+)$/.exec(name);
  return m ? { server: m[1], tool: m[2] } : null;
}

/** 知らないツールの入力を `key: value` の短い列にする（長い値は省き、配列は件数だけ） */
export function describeUnknownInput(input: Input, maxPairs = 4): string {
  const pairs: string[] = [];
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined || value === null || value === "") continue;
    let text: string;
    if (typeof value === "string") text = clip(value.replace(/\s+/g, " "), 40);
    else if (Array.isArray(value)) text = `${value.length}件`;
    else if (typeof value === "object") text = "{…}";
    else text = String(value);
    pairs.push(`${key}: ${text}`);
  }
  if (pairs.length > maxPairs) return `${pairs.slice(0, maxPairs).join("、")} …`;
  return pairs.join("、");
}

type TodoToolKind = "claude" | "agy" | "copilot" | "cursor";

/** ToDo を書くツールの呼び出しか（Claude Code とほかの AI のツールを同じ文にするため） */
function todoToolKind(name: string): TodoToolKind | null {
  if (name === "TodoWrite") return "claude";
  if (name === "update_steps" || name === "Run update_steps") return "agy";
  if (name === "update_todo") return "copilot";
  if (name === "update_todos" || name === "Update TODOs" || name.startsWith("Update TODOs:") || name.startsWith("Update TODOs ")) return "cursor";
  return null;
}

/** ToDo 一覧の件数（「5件（完了 2・作業中 1）」など。merge なら「3件を更新（…）」） */
function describeTodos(todos: unknown, opts: { merge?: boolean } = {}): string {
  if (!Array.isArray(todos)) return "";
  const counts: Record<TodoStatus, number> = { pending: 0, in_progress: 0, completed: 0, failed: 0, cancelled: 0 };
  for (const t of todos) counts[todoStatusOf((t as { status?: unknown } | null)?.status)] += 1;
  const detail = [
    counts.completed > 0 && `完了 ${counts.completed}`,
    counts.in_progress > 0 && `作業中 ${counts.in_progress}`,
    counts.failed > 0 && `できなかった ${counts.failed}`,
    counts.cancelled > 0 && `取りやめ ${counts.cancelled}`,
  ].filter(Boolean);
  const head = opts.merge ? `${todos.length}件を更新` : `${todos.length}件`;
  return `${head}${detail.length > 0 ? `（${detail.join("・")}）` : ""}`;
}

/** ほかの AI の ToDo ツールの入力を TodoWrite と同じ文にする */
function describeOtherTodos(name: string, input: Input): string | null {
  switch (todoToolKind(name)) {
    case "agy":
      return Array.isArray(input.steps) ? describeTodos(input.steps) : "";
    case "copilot":
      if (typeof input.todos === "string") return describeTodos(parseChecklistTodos(input.todos));
      return Array.isArray(input.todos) ? describeTodos(input.todos) : "";
    case "cursor": {
      if (Array.isArray(input.todos)) return describeTodos(input.todos, { merge: input.merge === true });
      const raw = typeof input.description === "string" && input.description !== name ? input.description : name;
      const body = /^Update TODOs[: ]\s*(.*)$/.exec(raw)?.[1]?.trim();
      return body !== undefined ? body : raw !== name && raw !== "Update TODOs" ? raw : "";
    }
    default:
      return null;
  }
}

/** TaskUpdate の変更（「#1 → 完了（名前: 新しい名前）」） */
function describeTaskUpdate(input: Input): string {
  const id = str(input.taskId);
  const status = str(input.status);
  let text = id ? `#${id}` : "";
  if (status) text += `${text ? " " : ""}→ ${(TODO_STATUS_LABELS as Record<string, string>)[status] ?? status}`;
  const extras = [
    str(input.subject) && `名前: ${clip(str(input.subject), 40)}`,
    str(input.description) && "説明を変更",
    str(input.owner) && `担当: ${str(input.owner)}`,
    Array.isArray(input.addBlockedBy) && input.addBlockedBy.length > 0 && `${input.addBlockedBy.map((b) => `#${String(b)}`).join("・")} の後`,
    Array.isArray(input.addBlocks) && input.addBlocks.length > 0 && `${input.addBlocks.map((b) => `#${String(b)}`).join("・")} の前`,
  ].filter(Boolean);
  return extras.length > 0 ? `${text}（${extras.join("・")}）` : text;
}

/** ToolSearch の検索語（`select:A,B` は名前の列にする） */
function describeToolSearch(query: string): string {
  if (!query.startsWith("select:")) return query;
  return query
    .slice("select:".length)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .join(", ");
}

/** AskUserQuestion の最初の質問（ほかにもあれば件数を添える） */
function describeQuestions(questions: unknown): string {
  if (!Array.isArray(questions) || questions.length === 0) return "";
  const first = clip(str((questions[0] as { question?: unknown } | null)?.question));
  return questions.length > 1 ? `${first}（ほか ${questions.length - 1} 件）` : first;
}

/** Claude Code のツールごとの入力の文（ツール名を除いた部分）。null ならツール固有の形がない */
function describeClaude(name: string, input: Input): string | null {
  switch (name) {
    case "Bash":
      return typeof input.command === "string" ? input.command : null;
    case "Grep":
    case "Glob": {
      const pattern = str(input.pattern);
      const path = str(input.path);
      return path ? `${pattern}（${path}）` : pattern;
    }
    case "NotebookEdit": {
      const cell = str(input.cell_id);
      return `${str(input.notebook_path)}${cell ? `（セル ${cell}）` : ""}`;
    }
    case "WebFetch":
      return str(input.url);
    case "WebSearch":
      return str(input.query);
    case "TodoWrite":
      return describeTodos(input.todos);
    case "TaskCreate":
      return clip(str(input.subject));
    case "TaskUpdate":
      return describeTaskUpdate(input);
    case "TaskList":
      return "";
    case "TaskGet":
      return str(input.taskId) ? `#${str(input.taskId)}` : "";
    case "TaskStop":
    case "TaskOutput":
      return str(input.task_id ?? input.shell_id);
    case "Monitor":
      return clip(str(input.description) || str(input.command));
    case "SendMessage": {
      const to = str(input.to);
      const body = clip(str(input.summary) || str(input.message), 50);
      return to ? `${to}: ${body}` : body;
    }
    case "Workflow":
      return describeWorkflow(input);
    case "SubagentHandback":
      return clip(str(input.message));
    case "ToolSearch":
      return describeToolSearch(str(input.query));
    case "Skill":
      return [str(input.skill), clip(str(input.args), 40)].filter(Boolean).join(" ");
    case "ExitPlanMode":
      // 計画の見出し（最初の行）だけ。全文は承認のときに見る
      return clip(str(input.plan).replace(/^#+\s*/, ""));
    case "EnterPlanMode":
      return "";
    case "AskUserQuestion":
      return describeQuestions(input.questions);
  }
  // サブエージェントは、依頼の概要と種類だけ（依頼の全文は「中身を見る」で見られる）
  if (isSubagentTool(name) && typeof input.description === "string") {
    return typeof input.subagent_type === "string" ? `${input.description}（${input.subagent_type}）` : input.description;
  }
  return null;
}

/** ワークフローの名前（保存した名前 → スクリプトの meta の name → スクリプトのファイル名）。続きからの再開ならそう添える */
function describeWorkflow(input: Input): string {
  const inScript = /\bname:\s*(["'`])(.+?)\1/.exec(str(input.script))?.[2];
  const name = str(input.name) || inScript || str(input.scriptPath).split("/").at(-1) || "";
  return `${clip(name)}${str(input.resumeFromRunId) ? "（続きから再開）" : ""}`;
}

/** Kickoff のツールの表（各機能の AiToolView）を受けて、ツールの文の関数を作る */
export function createToolText(kickoff: readonly AiToolView[]): ToolText {
  const views = new Map(kickoff.map((v) => [aiToolId(v), v]));
  const toolLabel = (name: string) => (todoToolKind(name) !== null ? "ToDo" : claudeToolLabel(name) ?? views.get(name)?.label ?? splitMcp(name)?.server ?? name);
  const describeToolInput = (name: string, input: Input): string => {
    // 表で持つ Kickoff のツールは表の 1 文
    const view = views.get(name);
    if (view) return clip(view.describe?.(input) ?? "");
    const known = describeClaude(name, input);
    if (known !== null) return known;
    const otherTodos = describeOtherTodos(name, input);
    if (otherTodos !== null) return otherTodos;
    const mcp = splitMcp(name);
    if (mcp) return [mcp.tool, describeUnknownInput(input)].filter(Boolean).join(" ");
    if (typeof input.file_path === "string") return input.file_path;
    if (typeof input.url === "string") return input.url;
    if (typeof input.query === "string") return input.query;
    if (typeof input.pattern === "string") return input.pattern;
    return describeUnknownInput(input);
  };
  return {
    toolLabel,
    describeToolInput,
    describeTool: (name, input) => joinLabel(toolLabel(name), describeToolInput(name, input)),
    describeApprovalInput: (name, input) => {
      if (name === "ExitPlanMode" && typeof input.plan === "string") return input.plan;
      // 何を動かすのかを確かめられるよう、スクリプトも全文
      if (name === "Workflow") return [describeWorkflow(input), str(input.script)].filter(Boolean).join("\n");
      // AI が作るチャットに送る依頼は、確かめられるよう切らずに全文（何を作るか・名前・作業場所は見出しと説明にある）
      if (isCreateChatTool(name) && typeof input.text === "string") return input.text;
      // ほかの AI の承認: 変えるファイル・書き込むフォルダは全部（files・folders）、Copilot の編集は差分（diff）も添える
      const others = [input.files, input.folders].flatMap((list) => (Array.isArray(list) ? list.filter((p): p is string => typeof p === "string" && p !== input.file_path) : []));
      const diff = typeof input.diff === "string" && input.diff.trim() ? [input.diff.trimEnd()] : [];
      return [describeToolInput(name, input), ...new Set(others), ...diff].join("\n");
    },
    summarizeTools: (calls) => summarizeTools(calls, (name) => todoToolKind(name) !== null),
  };
}

/** ツールの結果のうち、結果の欄に出す文（ツール検索の `[tool_reference]` のような意味のない行は除く。何も残らなければ空） */
export function visibleToolResult(content: string): string {
  if (!content.includes("[tool_reference]")) return content;
  return content
    .split("\n")
    .filter((line) => line.trim() !== "[tool_reference]")
    .join("\n")
    .trim();
}
