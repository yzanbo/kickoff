// チャットの記録が DB の中で占める大きさ。何人かの登録（チャットの記録・使用中のデータベース・ゴミ箱）が同じ答えを使う
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import type { Measuring } from "@/features/storage/core/index";

const BYTES_BY_CHAT = "SELECT chat_id, sum(octet_length(data)) AS bytes FROM chat_events GROUP BY chat_id";
/** 記録の表と、その索引・検索の表が使うページの大きさ */
const PAGES = `SELECT sum(pgsize) AS bytes FROM dbstat
  WHERE aggregate = TRUE AND (name IN (SELECT name FROM sqlite_schema WHERE tbl_name = 'chat_events') OR name GLOB 'chat_event_search*')`;

/** チャットごとの大きさ（記録のバイト数に、索引・検索の表・ページの余りの分を割り振ったおおよその値） */
export function recordSizes(m: Measuring): Promise<ReadonlyMap<number, number>> {
  return m.once("chat.recordSizes", async () => {
    const rows = await m.read<{ chat_id: number; bytes: number }>(BYTES_BY_CHAT);
    const [pages] = await m.read<{ bytes: number | null }>(PAGES);
    const total = rows.reduce((sum, r) => sum + r.bytes, 0);
    const ratio = total > 0 ? (pages?.bytes ?? total) / total : 1;
    return new Map(rows.map((r) => [r.chat_id, Math.round(r.bytes * ratio)]));
  });
}

/** ゴミ箱の行ごとの、一緒に入れたチャットの記録の大きさ */
export async function trashedRecordBytes(chats: Pick<ChatStoreDeps["chats"], "trashedRows">, m: Measuring): Promise<ReadonlyMap<string, number>> {
  const sizes = await recordSizes(m);
  const byItem = new Map<string, number>();
  for (const { id, trashed_with } of chats.trashedRows()) byItem.set(trashed_with, (byItem.get(trashed_with) ?? 0) + (sizes.get(id) ?? 0));
  return byItem;
}
