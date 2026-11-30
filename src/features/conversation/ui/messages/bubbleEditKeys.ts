// 送った発言の書き直しの書きかけのキー（純粋）: 「チャット:発言の ID」（storage の bubbleEdit）

/** 書きかけのキー */
export const bubbleEditKey = (chatId: number, eventId: number): string => `${chatId}:${eventId}`;

/** そのチャットの書きかけなら発言の ID（ほかのチャット・形の合わないキーは null） */
function eventOf(key: string, chatId: number): number | null {
  const head = `${chatId}:`;
  if (!key.startsWith(head)) return null;
  const id = Number(key.slice(head.length));
  return Number.isInteger(id) ? id : null;
}

/** そのチャットの書きかけか（チャットを消したときに消す） */
export const isBubbleEditOf = (key: string, chatId: number): boolean => eventOf(key, chatId) !== null;

/** そのチャットの、eventId（巻き戻した発言）とそれより後ろの発言の書きかけか（巻き戻すと後ろの発言は消え、巻き戻した発言は送り直したため） */
export function isBubbleEditFrom(key: string, chatId: number, eventId: number): boolean {
  const id = eventOf(key, chatId);
  return id !== null && id >= eventId;
}
