// 定型文の追加・編集の書きかけ（名前・本文・使う範囲）を残す形と解析（純粋。storage.ts が読むので、React・ほかの機能を読まない）
import { isRecord } from "@shared/foundation/record";
import type { SnippetScope } from "@shared/snippets/types";

/** 編集欄の中身 */
export interface SnippetFields {
  label: string;
  text: string;
  /**
   * 「すべてのプロジェクト」にしていても、選んでいたプロジェクト・グループを残す
   * （「選んだプロジェクト」に戻したときに選び直さなくて済むように。保存するときに normalizeScope で空にする）
   */
  scope: SnippetScope;
}

/** 残しておく書きかけ */
export interface SnippetDraft extends Omit<SnippetFields, "scope"> {
  /** 変えた範囲。変えていなければ null（書いている間に、グループの削除などで保存してある範囲が変わっても、前の範囲で上書きしないため） */
  scope: SnippetScope | null;
  /** 範囲をタグで選んだ形の書きかけ（いまの範囲には読み替えられない。draftInForm が扱う） */
  scopeOutdated?: true;
}

const isNumbers = (v: unknown): v is number[] => Array.isArray(v) && v.every((x) => typeof x === "number");
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** 範囲を読む。グループでなくタグ（tags）で選んだ形も読み、タグが入っていれば scopeOutdated を付ける */
function parseScope(value: unknown): Pick<SnippetDraft, "scope" | "scopeOutdated"> | undefined {
  if (value === null) return { scope: null };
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

const sameScope = (a: SnippetScope, b: SnippetScope): boolean => a.all_projects === b.all_projects && sameList(a.project_ids, b.project_ids) && sameList(a.project_group_ids, b.project_group_ids);

/** 2 つの書きかけの中身が同じか */
export const sameSnippetDraft = (a: SnippetDraft, b: SnippetDraft): boolean =>
  a.label === b.label && a.text === b.text && (a.scope === null || b.scope === null ? a.scope === b.scope : sameScope(a.scope, b.scope));

const NEW_KEY_PREFIX = "new:";

/** 新しく作る定型文の書きかけのキー（開いた所ごと: 設定はすべて = all、プロジェクトの設定・定型文の列はそのプロジェクト） */
export const newSnippetDraftKey = (projectId: number | null): string => `${NEW_KEY_PREFIX}${projectId ?? "all"}`;

/**
 * 書きかけの範囲のうち使うもの（なければ null = 書き始める前の範囲を使う）。範囲をタグで選んだ形の書きかけは、保存した定型文なら使わない
 * （タグを落としただけの範囲で保存すると、タグから移したグループが外れるため）。新規なら、残りのプロジェクトだけを使う
 */
const usableScope = (stored: SnippetDraft | null, draftKey: string): SnippetScope | null =>
  stored?.scopeOutdated && !draftKey.startsWith(NEW_KEY_PREFIX) ? null : (stored?.scope ?? null);

/** 編集欄に出す中身（base = 書き始める前。保存した定型文なら、いま保存してある中身） */
export const draftInForm = (stored: SnippetDraft | null, base: SnippetFields, draftKey: string): SnippetFields =>
  stored ? { label: stored.label, text: stored.text, scope: usableScope(stored, draftKey) ?? base.scope } : base;

/** 欄を変えたあとに残す書きかけ（書き始める前と同じに戻ったら null = 残さない） */
export function editedDraft(stored: SnippetDraft | null, patch: Partial<SnippetFields>, base: SnippetFields, draftKey: string): SnippetDraft | null {
  const { label, text } = { ...draftInForm(stored, base, draftKey), ...patch };
  const picked = patch.scope ?? usableScope(stored, draftKey);
  const scope = picked && !sameScope(picked, base.scope) ? picked : null;
  return label === base.label && text === base.text && scope === null ? null : { label, text, scope };
}
