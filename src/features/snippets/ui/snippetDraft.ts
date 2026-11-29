// 定型文の追加・編集の書きかけ（名前・本文・使う範囲）を残す形と解析（純粋。storage.ts が読むので、React・ほかの機能を読まない）

/** 書きかけ（scope は範囲の選択の値: all = すべてのプロジェクト / プロジェクトの ID の文字） */
export interface SnippetDraft {
  label: string;
  text: string;
  scope: string;
}

/** 残しておいた書きかけ（形が合わなければ undefined = ない） */
export function parseSnippetDraft(value: unknown): SnippetDraft | null | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v.label !== "string" || typeof v.text !== "string" || typeof v.scope !== "string") return undefined;
  return { label: v.label, text: v.text, scope: v.scope };
}

/** 書きかけが、書き始める前（保存した定型文・空の新規）と同じか（同じなら残さない） */
export const sameSnippetDraft = (a: SnippetDraft, b: SnippetDraft): boolean => a.label === b.label && a.text === b.text && a.scope === b.scope;

/** 新しく作る定型文の書きかけのキー（開いた所ごと: 設定はすべて = all、プロジェクトの設定・チャット欄の帯はそのプロジェクト） */
export const newSnippetDraftKey = (projectId: number | null): string => `new:${projectId ?? "all"}`;
