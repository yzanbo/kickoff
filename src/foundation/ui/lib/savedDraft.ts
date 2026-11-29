// 保存した値のある欄の書きかけの決まり（純粋。部品は hooks/useSavedDraft.ts）

/** 書きかけ（null = ない）と保存した値から、欄に出す文 */
export const shownText = (draft: string | null, saved: string): string => draft ?? saved;

/** 欄を書き換えたときに残す書きかけ（保存した値と同じに戻したら、書きかけはない = null） */
export const nextDraft = (text: string, saved: string): string | null => (text === saved ? null : text);

/**
 * 「保存していない書きかけ」を出すか: 欄を出したときに書きかけが残っていて（restored）、いまも保存した値と違う間。
 * 書いている途中（欄を出してから書き始めた）には出さない
 */
export const showsUnsaved = (restored: boolean, draft: string | null, saved: string): boolean => restored && draft !== null && draft !== saved;
