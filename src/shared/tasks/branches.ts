// タスクの新しいワークツリーのブランチの名前（「タスクを実行する」の欄の初めの名前・接頭辞の候補と既定・AI に考えてもらった案）。
// 既定は task/0095（どのタスクのブランチか分かるように）。ワークツリーが使っている名前とは重ねない
import { formatTaskNumber } from "@shared/chat/chatTask";

/** ブランチ名接頭辞の固定候補（これに加えて null = 「なし」を選べる） */
export const TASK_BRANCH_PREFIXES = ["task/", "feature/", "fix/", "hotfix/", "refactor/", "docs/", "test/", "chore/"] as const;
export type TaskBranchPrefix = (typeof TASK_BRANCH_PREFIXES)[number];
/** 選択値（8 候補または「なし」= null） */
export type TaskBranchPrefixChoice = TaskBranchPrefix | null;

/** プロジェクトごとのブランチ名接頭辞の固定設定 */
export interface TaskBranchSettings {
  default_prefix: TaskBranchPrefixChoice;
  ai_can_edit_prefix: boolean;
}

/** 未設定プロジェクトの既定値（task/ かつ AI 編集可） */
export const DEFAULT_TASK_BRANCH_SETTINGS: TaskBranchSettings = {
  default_prefix: "task/",
  ai_can_edit_prefix: true,
};

/** 8 候補のいずれかか */
export function isTaskBranchPrefix(value: unknown): value is TaskBranchPrefix {
  return typeof value === "string" && (TASK_BRANCH_PREFIXES as readonly string[]).includes(value);
}

/** 8 候補または null（「なし」）か */
export function isTaskBranchPrefixChoice(value: unknown): value is TaskBranchPrefixChoice {
  return value === null || isTaskBranchPrefix(value);
}

/** ブランチの名前（英語の部分）の文字数の上限 */
const MAX_BRANCH_SLUG_CHARS = 40;

/** 接頭辞と後ろの名前を 1 つのブランチ名へつなぐ */
export function joinTaskBranch(prefix: TaskBranchPrefixChoice, suffix: string): string {
  return prefix === null ? suffix : `${prefix}${suffix}`;
}

/** ブランチ名全体から 8 候補の接頭辞と後ろの名前に分ける（候補と一致しなければ prefix は null） */
export function splitTaskBranch(full: string): { prefix: TaskBranchPrefixChoice; suffix: string } {
  const prefix = TASK_BRANCH_PREFIXES.find((p) => full.startsWith(p)) ?? null;
  return prefix === null ? { prefix: null, suffix: full } : { prefix, suffix: full.slice(prefix.length) };
}

/** 接頭辞を変更し、「なし」でスラッシュ入り手入力があった状態から 8 候補を選ぶときは先頭 `…/` を置換して二重接頭辞を防ぐ */
export function applyTaskBranchPrefix(
  currentPrefix: TaskBranchPrefixChoice,
  currentSuffix: string,
  nextPrefix: TaskBranchPrefixChoice,
): { prefix: TaskBranchPrefixChoice; suffix: string; branch: string } {
  const suffix = currentPrefix === null && nextPrefix !== null ? currentSuffix.replace(/^[^/]*\//, "") : currentSuffix;
  return { prefix: nextPrefix, suffix, branch: joinTaskBranch(nextPrefix, suffix) };
}

/** 初めの名前（既定は task/0095） */
export const taskBranchBase = (number: number, prefix: TaskBranchPrefixChoice = "task/"): string =>
  joinTaskBranch(prefix, formatTaskNumber(number));

/** 文字列からブランチ名末尾に使える英語の小文字・数字・ハイフンの部分を取り出す（長ければ単語の切れ目で切る） */
function cleanSlugPart(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length <= MAX_BRANCH_SLUG_CHARS) return slug;
  const cut = slug.slice(0, MAX_BRANCH_SLUG_CHARS + 1);
  const at = cut.lastIndexOf("-");
  return (at > 0 ? cut.slice(0, at) : cut.slice(0, MAX_BRANCH_SLUG_CHARS)).replace(/-+$/, "");
}

/** 先頭の重複したタスク番号を除き、<4桁番号>-<案内> の形にそろえる（案内が空なら null） */
function numberedSuffix(number: number, rawSlug: string): string | null {
  const slug = cleanSlugPart(rawSlug);
  const rest = slug.replace(new RegExp(`^0*${number}(?:-|$)`), "");
  return rest ? `${formatTaskNumber(number)}-${rest}` : null;
}

/**
 * AI の案（英語の小文字・数字・ハイフンの部分）からブランチの名前を作る（task/0095-<案>）。
 * 案が同じ番号で始まっていれば重ねない。案が空なら null
 */
export function aiTaskBranch(number: number, slug: string, prefix: TaskBranchPrefixChoice = "task/"): string | null {
  const suffix = numberedSuffix(number, slug);
  return suffix ? joinTaskBranch(prefix, suffix) : null;
}

/** 候補外の接頭辞を含む複数階層の先頭部分を Git 参照に使える文字列へ正規化する */
function cleanPrefixSegments(rawPrefix: string): string {
  const segments = rawPrefix
    .split("/")
    .map((seg) =>
      seg
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "-")
        .replace(/\.{2,}/g, ".")
        .replace(/^[-.]+|[-.]+$/g, "")
        .replace(/\.lock$/i, ""),
    )
    .filter((seg) => seg.length > 0);
  return segments.length > 0 ? `${segments.join("/")}/` : "";
}

/**
 * AI の答えの中の名前（前置き・飾りを外した最初の行）。名前だけを返すよう頼んでも、モデルによっては前置きや飾りが付く。
 * 太字の ** とバッククォートを外し、行の最後の「:」「：」より後ろを使う（「:」はブランチ名に使えないので、「Branch name: feature/x」の前置きだけが外れる）。
 * 「:」で終わる前置きだけの行（「Branch name:」）は飛ばして次の行を読む
 */
function branchLineOf(answer: string): string {
  for (const raw of answer.split("\n")) {
    const line = raw.replace(/\*\*|`/g, "").trim();
    const colon = Math.max(line.lastIndexOf(":"), line.lastIndexOf("："));
    const name = line.slice(colon + 1).replace(/^["'「『]+|["'」』]+$/g, "").trim();
    if (name) return name;
  }
  return "";
}

/**
 * AI の回答文からブランチ名・接頭辞選択・右側入力欄の値を決める。
 * aiCanEditPrefix が false のときは左端に表示中の接頭辞（または「なし」）を強制し、true のときは 8 候補一致なら左端へ反映、
 * 候補外や接頭辞なしは左端「なし」にして右欄へ接頭辞付きまたは番号付き名前を返す
 */
export function resolveTaskBranchSuggestion(
  number: number,
  answer: string,
  opts: { prefix: TaskBranchPrefixChoice; aiCanEditPrefix: boolean },
): { branch: string; prefix: TaskBranchPrefixChoice; suffix: string } | null {
  const line = branchLineOf(answer);
  // 文になっている答え（エラー・利用上限の知らせ・説明）は名前に使わない。「.」はブランチ名に使えるので、後ろに空白が続くときだけ文の区切りとみなす
  if (!line || /[。！？!?]|\.\s/.test(line)) return null;

  if (!opts.aiCanEditPrefix) {
    const tail = line.slice(line.lastIndexOf("/") + 1);
    const suffix = numberedSuffix(number, tail);
    return suffix ? applyTaskBranchPrefix(null, suffix, opts.prefix) : null;
  }

  const lastSlash = line.lastIndexOf("/");
  if (lastSlash < 0) {
    const suffix = numberedSuffix(number, line);
    return suffix ? { prefix: null, suffix, branch: suffix } : null;
  }

  const tail = numberedSuffix(number, line.slice(lastSlash + 1));
  if (!tail) return null;
  const normalizedPrefix = cleanPrefixSegments(line.slice(0, lastSlash));
  if (!normalizedPrefix) return { prefix: null, suffix: tail, branch: tail };
  if (isTaskBranchPrefix(normalizedPrefix)) {
    return { prefix: normalizedPrefix, suffix: tail, branch: joinTaskBranch(normalizedPrefix, tail) };
  }
  const full = `${normalizedPrefix}${tail}`;
  return { prefix: null, suffix: full, branch: full };
}

/** ワークツリーが使っていない名前（使っていれば -2・-3…を付ける） */
export function unusedBranch(base: string, usedBranches: readonly (string | null)[]): string {
  const used = new Set(usedBranches);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}
