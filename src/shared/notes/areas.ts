// ノートの置き場（ふつうのノート / AI に見せないノート）。コア・画面・スマホで同じ一覧と呼び名を使う

/**
 * ノートの置き場。notes = ふつうのノート（ノートのフォルダ。AI が読み書きする）/ ai_hidden = AI に見せないノート
 * （Kickoff のデータのフォルダの下の _ai-hidden。AI に場所を渡さず、読むのも断る）。API で省いたときは notes
 */
export const NOTE_AREAS = ["notes", "ai_hidden"] as const;
export type NoteArea = (typeof NOTE_AREAS)[number];

/** 置き場の画面の呼び名 */
export const NOTE_AREA_LABELS: Record<NoteArea, string> = { notes: "ノート", ai_hidden: "AI に見せないノート" };
