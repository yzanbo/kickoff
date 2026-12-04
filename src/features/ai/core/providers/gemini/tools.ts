import path from "node:path";
import type { AcpPlanFile, AcpSubagentCall } from "@/features/ai/core/providers/acp/delegation";
import type { ToolCall } from "@/features/ai/core/providers/acp/protocol";
import { pathsOf } from "@/features/ai/core/providers/acp/updates";

/** agy の独自のツールの読み方（ACP に決まりがないもの。agy 1.5.24 で確かめた形） */

const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * サブエージェントの起動（invoke_subagent）: kind=other・題 "Run invoke_subagent"・rawInput の Prompt（依頼）・Role（役目の名前）・TypeName（種類）。
 * 呼び出しはすぐ終わったと届き、中のツールは承認の頼みが要るものだけが届く。ほかのツールなら null
 */
export function agySubagentOf(call: ToolCall): AcpSubagentCall | null {
  if (!/\binvoke_subagent\b/.test(`${call.name ?? ""} ${call.title ?? ""}`)) return null;
  const raw = record(call.rawInput);
  const role = text(raw.Role);
  const type = text(raw.TypeName);
  return { description: role ?? type ?? "サブエージェント", prompt: text(raw.Prompt), subagentType: type };
}

/** agy が計画モードで書く計画の文書の名前（agy の置き場の brain/<会話>/ の下） */
const PLAN_FILE = "implementation_plan.md";

/**
 * 計画モードで agy が書いた計画の文書: kind=edit で、agy の置き場の brain/<会話>/implementation_plan.md を承認を聞かずに書く
 * （rawInput に ArtifactMetadata と中身の Content が載る）。場所はファイルの欄・locations か、題の "File <作業フォルダからの相対パス>"。違えば null
 */
export function agyPlanFileOf(call: ToolCall, cwd: string): AcpPlanFile | null {
  if (call.kind !== "edit") return null;
  const fromTitle = /^File (.+)$/.exec(call.title ?? "")?.[1];
  const candidates = [...pathsOf(call), ...(fromTitle ? [path.resolve(cwd, fromTitle)] : [])];
  const file = candidates.find((p) => path.basename(p) === PLAN_FILE && path.basename(path.dirname(path.dirname(p))) === "brain");
  if (!file) return null;
  const content = record(call.rawInput).Content;
  return { path: file, content: typeof content === "string" ? content : null };
}
