// 定型文の追加・編集の書きかけ（名前・本文・使う範囲）を残す形と解析（純粋。storage.ts が読むので、React・ほかの機能を読まない）
import { isRecord } from "@shared/foundation/record";
import type { SnippetScope } from "@shared/snippets/types";

/**
 * 書きかけ。scope は「すべてのプロジェクト」にしていても、選んでいたプロジェクト・タグを残す
 * （「選んだプロジェクト」に戻したときに選び直さなくて済むように。保存するときに normalizeScope で空にする）
 */
export interface SnippetDraft {
  label: string;
  text: string;
  scope: SnippetScope;
}

const isNumbers = (v: unknown): v is number[] => Array.isArray(v) && v.every((x) => typeof x === "number");
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

function parseScope(value: unknown): SnippetScope | undefined {
  if (!isRecord(value) || typeof value.all_projects !== "boolean" || !isNumbers(value.project_ids) || !isStrings(value.tags)) return undefined;
  return { all_projects: value.all_projects, project_ids: value.project_ids, tags: value.tags };
}

/** 残しておいた書きかけ（形が合わなければ undefined = ない） */
export function parseSnippetDraft(value: unknown): SnippetDraft | null | undefined {
  if (!isRecord(value) || typeof value.label !== "string" || typeof value.text !== "string") return undefined;
  const scope = parseScope(value.scope);
  return scope ? { label: value.label, text: value.text, scope } : undefined;
}

const sameList = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** 書きかけが、書き始める前（保存した定型文・空の新規）と同じか（同じなら残さない） */
export const sameSnippetDraft = (a: SnippetDraft, b: SnippetDraft): boolean =>
  a.label === b.label && a.text === b.text && a.scope.all_projects === b.scope.all_projects && sameList(a.scope.project_ids, b.scope.project_ids) && sameList(a.scope.tags, b.scope.tags);

/** 新しく作る定型文の書きかけのキー（開いた所ごと: 設定はすべて = all、プロジェクトの設定・チャット欄の帯はそのプロジェクト） */
export const newSnippetDraftKey = (projectId: number | null): string => `new:${projectId ?? "all"}`;
