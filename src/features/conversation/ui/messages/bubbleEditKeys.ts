// 送った発言の書き直しの書きかけのキー（純粋）: 「チャット:発言の ID」（storage の bubbleEdit）

/** 書きかけのキー */
export const bubbleEditKey = (chatId: number, eventId: number): string => `${chatId}:${eventId}`;

/** そのチャットの、eventId（巻き戻した発言）とそれより後ろの発言の書きかけか（巻き戻すと後ろの発言は消え、巻き戻した発言は送り直したため） */
export function isBubbleEditFrom(key: string, chatId: number, eventId: number): boolean {
  const head = `${chatId}:`;
  if (!key.startsWith(head)) return false;
  const id = Number(key.slice(head.length));
  return Number.isInteger(id) && id >= eventId;
}
