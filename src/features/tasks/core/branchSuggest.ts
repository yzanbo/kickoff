// タスクの新規ワークツリー用ブランチ名提案（AI への 1 回問い合わせ・接頭辞編集可否の適用・Git ブランチ名検証・既存重複回避）
import fs from "node:fs/promises";
import path from "node:path";
import { formatTaskNumber } from "@shared/chat/chatTask";
import { unusedBranch } from "@shared/foundation/worktreeBase";
import type { Project } from "@shared/projects/types";
import type { ProviderId } from "@shared/settings/types";
import {
  resolveTaskBranchSuggestion,
  type TaskBranchPrefixChoice,
  type TaskBranchSettings,
} from "@shared/tasks/branches";
import { isTaskDoc, SPEC_DIR, specFileOf, taskNameOf, type TaskFileTime } from "@shared/tasks/names";
import type { TaskBranchNameBody, TaskBranchNameResult } from "@shared/tasks/types";
import { asInvalid, Invalid } from "@/foundation/core/errors";
import { isBranchName } from "@/foundation/core/workplace/reads";
import { listWorktrees } from "@/foundation/core/workplace/worktrees";
import { canAsk, type AgentProvider, type AskOptions } from "@/features/ai/core/index";
import type { TaskRow } from "./db/tasks";

/** ブランチの名前の案の元にする仕様書の頭の文字数 */
const BRANCH_SOURCE_CHARS = 1500;
/** プロンプトに渡す元文の上限 */
const MAX_BRANCH_SOURCE_CHARS = 2000;

/** HTML の仕様書から、画面に見える文だけを大まかに取り出す（頭の <style> だけで上限に達して、中身が 1 つも入らないのを防ぐ） */
const visibleText = (html: string): string =>
  html
    .replace(/<(style|script|title)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->|<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** タスクの仕様書（画面と同じ specFileOf で選ぶ）の頭。なければ・読めなければ null（名前だけで聞く） */
async function taskSpecHead(folder: string, name: string): Promise<string | null> {
  const names = await fs.readdir(path.join(folder, SPEC_DIR)).catch(() => []);
  const files = await Promise.all(
    names.filter(isTaskDoc).map(async (file): Promise<TaskFileTime[]> => {
      const stat = await fs.stat(path.join(folder, SPEC_DIR, file)).catch(() => null);
      return stat?.isFile() ? [{ path: `${SPEC_DIR}/${file}`, modified_at: stat.mtime.toISOString() }] : [];
    }),
  );
  const spec = specFileOf(files.flat(), name);
  if (spec === null) return null;
  const text = await fs.readFile(path.join(folder, spec.path), "utf8").catch(() => null);
  return text === null ? null : (/\.html$/i.test(spec.path) ? visibleText(text) : text).slice(0, BRANCH_SOURCE_CHARS);
}

/** 接頭辞編集可否・左端接頭辞・補足指示を含めたブランチ名提案プロンプトを組み立てる */
export function taskBranchPrompt(params: {
  name: string;
  head: string | null;
  number: number;
  prefix: TaskBranchPrefixChoice;
  aiCanEditPrefix: boolean;
  instruction?: string;
}): string {
  const source = (params.head === null ? `タスク「${params.name}」` : `タスク「${params.name}」\n\n${params.head}`).slice(0, MAX_BRANCH_SOURCE_CHARS);
  const note = params.instruction?.trim() ? `\n\nブランチ名の指示:\n${params.instruction.trim()}` : "";
  if (!params.aiCanEditPrefix) {
    const fixedLabel = params.prefix === null ? "接頭辞なし" : `接頭辞「${params.prefix}」固定`;
    return (
      `次の作業をする Git のブランチ名の後ろに使う、英語の小文字の単語 2〜5 個をハイフンでつないだ短い名前（例: fix-login-timeout）だけを 1 行で出力してください。` +
      `接頭辞（${fixedLabel}）とタスク番号（${formatTaskNumber(params.number)}）は後で付くため、接頭辞・番号・説明・記号・引用符は出力しないでください。` +
      `指示に接頭辞の指定があっても先頭の接頭辞は出力せず、後ろの名前の参考にだけ使ってください。\n\n---\n${source}${note}`
    );
  }
  return (
    `次の作業をする Git のブランチ名を考えてください。接頭辞（基本候補: task/・feature/・fix/・hotfix/・refactor/・docs/・test/・chore/、または内容や指示に応じた任意の接頭辞・接頭辞なし）と、` +
    `英語の小文字の単語 2〜5 個をハイフンでつないだ短い名前を組み合わせ（例: feature/review-target または cleanup-queue）、1 行だけで出力してください。` +
    `説明・記号・引用符は付けないでください。\n\n---\n${source}${note}`
  );
}

export interface SuggestTaskBranchDeps {
  require(project: Project, number: number): TaskRow;
  folderPathOf(project: Project, folder: string): string;
  providers: Record<ProviderId, AgentProvider>;
  branchSettings: { get(projectId: number): TaskBranchSettings };
  visible(project: Project): boolean;
}

/** AI にブランチ名を 1 回問い合わせ、接頭辞設定の反映・Git 形式検証・既存ワークツリー重複回避まで済ませた結果を返す */
export async function suggestTaskBranch(
  deps: SuggestTaskBranchDeps,
  project: Project,
  number: number,
  body: TaskBranchNameBody,
): Promise<TaskBranchNameResult> {
  const task = deps.require(project, number);
  const ai = deps.providers[body.provider];
  if (!canAsk(ai)) throw new Invalid("この AI にはブランチの名前を聞けません");
  const saved = deps.branchSettings.get(project.id);
  const prefix = body.prefix !== undefined ? body.prefix : saved.default_prefix;
  const aiCanEditPrefix = body.ai_can_edit_prefix !== undefined ? body.ai_can_edit_prefix : saved.ai_can_edit_prefix;
  const name = taskNameOf(task.folder);
  const head = deps.visible(project) ? await taskSpecHead(deps.folderPathOf(project, task.folder), name) : null;
  const askOptions: AskOptions | undefined =
    body.model !== undefined || body.effort !== undefined
      ? {
          ...(body.model !== undefined ? { modelId: body.model } : {}),
          ...(body.effort !== undefined ? { effort: body.effort } : {}),
        }
      : undefined;
  const prompt = taskBranchPrompt({
    name,
    head,
    number: task.number,
    prefix,
    aiCanEditPrefix,
    instruction: body.instruction,
  });
  const answer = await ai.ask(prompt, askOptions).catch(asInvalid);
  const resolved = resolveTaskBranchSuggestion(task.number, answer, { prefix, aiCanEditPrefix });
  if (resolved === null) throw new Invalid("AI の答えからブランチの名前を作れませんでした");
  if (!(await isBranchName(resolved.branch))) throw new Invalid("AI の答えから正しいブランチ名を作れませんでした");
  const used = project.kind === "common" ? [] : (await listWorktrees(project.repo_path).catch(() => [])).map((w) => w.branch);
  const branch = unusedBranch(resolved.branch, used);
  const suffix = resolved.prefix !== null ? branch.slice(resolved.prefix.length) : branch;
  return { branch, prefix: resolved.prefix, suffix };
}
