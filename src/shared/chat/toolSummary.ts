// ツールのまとまりの要約（「2個のファイルを編集 および 3個のコマンドを実行」）。ツールの文 toolText.ts が使う
import { isEditTool, toolKindOf, type ToolKind } from "@shared/ai/claudeTools";

type Input = Record<string, unknown>;

/** 要約に数える 1 回の呼び出し（id はファイルのないツールの数え分け） */
export interface ToolCallText {
  name: string;
  input?: unknown;
  id: number;
}

/** 回数で数えるツールの種類（並びは要約に出す順。先頭のコマンドの次に、ファイルの読み取りを挟む。編集・読み取りはファイルの数で数える） */
const COUNTED_KINDS: readonly { kinds: readonly ToolKind[]; text: (n: number) => string }[] = [
  { kinds: ["command"], text: (n) => `${n}個のコマンドを実行` },
  { kinds: ["search", "webSearch"], text: (n) => `${n}回検索` },
  { kinds: ["fetch"], text: (n) => `${n}件のページを取得` },
  { kinds: ["todoAdd"], text: (n) => `ToDo を${n}件追加` },
  { kinds: ["todoUpdate"], text: (n) => `ToDo を${n}件更新` },
  { kinds: ["todoCheck"], text: (n) => `ToDo を${n}回確認` },
  { kinds: ["toolSearch"], text: (n) => `ツールを${n}回検索` },
  { kinds: ["skill"], text: (n) => `スキルを${n}回使用` },
  { kinds: ["subagent"], text: (n) => `サブエージェントを${n}件起動` },
  { kinds: ["workflow"], text: (n) => `ワークフローを${n}件起動` },
  { kinds: ["message"], text: (n) => `メッセージを${n}件送信` },
  { kinds: ["watch"], text: (n) => `作業の様子を${n}回確認` },
  { kinds: ["stop"], text: (n) => `作業を${n}件停止` },
  { kinds: ["question"], text: (n) => `${n}件の質問` },
  { kinds: ["plan"], text: (n) => `計画を${n}回提示` },
];
const COUNT_OF = new Map(COUNTED_KINDS.flatMap((c, i) => c.kinds.map((kind) => [kind, i] as const)));

/** まとまりの要約（編集・読み取りはファイルの数、それ以外は種類ごとの回数。分類できないものだけ「その他」）。isOtherTodo: Claude Code のほかの AI の ToDo のツールか */
export function summarizeTools(calls: readonly ToolCallText[], isOtherTodo: (name: string) => boolean): string {
  const edited = new Set<string>();
  const read = new Set<string>();
  const counts = COUNTED_KINDS.map(() => 0);
  let kickoff = 0;
  let mcp = 0;
  let others = 0;
  for (const t of calls) {
    const input = (t.input ?? {}) as Input;
    const file = String(input.file_path ?? input.notebook_path ?? t.id);
    const kind = toolKindOf(t.name) ?? (isOtherTodo(t.name) ? "todoUpdate" : null);
    const counted = kind === null ? undefined : COUNT_OF.get(kind);
    if (isEditTool(t.name)) edited.add(file);
    else if (kind === "read") read.add(file);
    else if (counted !== undefined) counts[counted] += 1;
    else if (t.name.startsWith("mcp__kickoff_")) kickoff += 1;
    else if (t.name.startsWith("mcp__")) mcp += 1;
    else others += 1;
  }
  const [commands, ...rest] = COUNTED_KINDS.map((c, i) => (counts[i] > 0 ? c.text(counts[i]) : ""));
  const parts = [
    edited.size > 0 && `${edited.size}個のファイルを編集`,
    commands,
    read.size > 0 && `${read.size}個のファイルを読み取り`,
    ...rest,
    kickoff > 0 && `Kickoff を${kickoff}回使用`,
    mcp > 0 && `MCP のツールを${mcp}回使用`,
    others > 0 && `その他のツールを${others}回使用`,
  ].filter((part): part is string => Boolean(part));
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join("、")} および ${parts[parts.length - 1]}`;
}
