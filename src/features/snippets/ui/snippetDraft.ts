// 定型文の追加・編集の書きかけ（名前・本文・使う範囲）を残す形と解析（純粋。storage.ts が読むので、React・ほかの機能を読まない）
import { isRecord } from "@shared/foundation/record";
import type { SnippetScope } from "@shared/snippets/types";

/**
 * 書きかけ。scope は「すべてのプロジェクト」にしていても、選んでいたプロジェクト・グループを残す
 * （「選んだプロジェクト」に戻したときに選び直さなくて済むように。保存するときに normalizeScope で空にする）
 */
export interface SnippetDraft {
  label: string;
  text: string;
  scope: SnippetScope;
  /** 範囲をタグで選んだ形の書きかけ（いまの範囲には読み替えられない。draftInForm が扱う） */
  scopeOutdated?: true;
}

const isNumbers = (v: unknown): v is number[] => Array.isArray(v) && v.every((x) => typeof x === "number");
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** 範囲を読む。グループでなくタグ（tags）で選んだ形も読み、タグが入っていれば scopeOutdated を付ける */
function parseScope(value: unknown): Pick<SnippetDraft, "scope" | "scopeOutdated"> | undefined {
  if (!isRecord(value) || typeof value.all_projects !== "boolean" || !isNumbers(value.project_ids)) return undefined;
  const picked = { all_projects: value.all_projects, project_ids: value.project_ids };
  if (isNumbers(value.project_group_ids)) return { scope: { ...picked, project_group_ids: value.project_group_ids } };
  if (!isStrings(value.tags)) return undefined;
  return { scope: { ...picked, project_group_ids: [] }, ...(value.tags.length > 0 ? { scopeOutdated: true as const } : {}) };
}

/** 残しておいた書きかけ（形が合わなければ undefined = ない） */
export function parseSnippetDraft(value: unknown): SnippetDraft | null | undefined {
  if (!isRecord(value) || typeof value.label !== "string" || typeof value.text !== "string") return undefined;
  const scope = parseScope(value.scope);
  return scope && { label: value.label, text: value.text, ...scope, ...(value.scopeOutdated === true ? { scopeOutdated: true as const } : {}) };
}

const sameList = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** 書きかけが、書き始める前（保存した定型文・空の新規）と同じか（同じなら残さない） */
export const sameSnippetDraft = (a: SnippetDraft, b: SnippetDraft): boolean =>
  a.label === b.label && a.text === b.text && a.scope.all_projects === b.scope.all_projects && sameList(a.scope.project_ids, b.scope.project_ids) && sameList(a.scope.project_group_ids, b.scope.project_group_ids);

const NEW_KEY_PREFIX = "new:";

/** 新しく作る定型文の書きかけのキー（開いた所ごと: 設定はすべて = all、プロジェクトの設定・定型文の列はそのプロジェクト） */
export const newSnippetDraftKey = (projectId: number | null): string => `${NEW_KEY_PREFIX}${projectId ?? "all"}`;

/**
 * 編集欄に出す中身（書きかけがなければ base = 書き始める前）。範囲をタグで選んだ形の書きかけは、保存した定型文なら保存してある範囲を使う
 * （タグを落としただけの範囲で保存すると、タグから移したグループが外れるため）。新規なら、残りのプロジェクトだけを使う
 */
export function draftInForm(stored: SnippetDraft | null, base: SnippetDraft, draftKey: string): SnippetDraft {
  if (!stored) return base;
  const { scopeOutdated, ...draft } = stored;
  return scopeOutdated && !draftKey.startsWith(NEW_KEY_PREFIX) ? { ...draft, scope: base.scope } : draft;
}
