// 記録で引き継ぐ文を用意する（添付の場所を引き、長ければ全文を添付の置き場（どの AI からも読める）に置く）。文の形は transcriptHandoff.ts
import type { ChatEvent, ChatEventDataOf } from "@shared/chat/chatEvent";
import type { FileAttachment } from "@shared/chat/types";
import type { ChatAttachments } from "./ports";
import { inlineTail, segmentLines, transcriptAttachments, transcriptHeader, transcriptSegments, type TranscriptRange } from "./transcriptHandoff";

/** 記録で引き継ぐ文に使う添付の API */
export type TranscriptFiles = Pick<ChatAttachments, "saveText" | "locate">;

/** 記録で引き継ぐ文を作る材料（添付と、写して始めたチャットの元の記録を読む記録の店） */
export interface TranscriptSources {
  files: TranscriptFiles;
  events: { list(chatId: number): ChatEvent[] };
}

export interface TranscriptHandoff {
  /** 新しい会話に送る指示に添える文 */
  context: string;
  /** 全文のファイル（長いときだけ）。呼ぶ側が区切りの記録に付けて残す（片付けは添付と同じ。どこからも使われなくなったら消える） */
  created: FileAttachment[];
  /** 見つからなかった添付 */
  missing: { eventId: number; id: string; name: string }[];
}

/**
 * 記録で引き継いだ印（transcript_handoff）の中身。全文のファイルは添付に付けて残す
 * （fromChatId: 写して始めた子チャットの、写した元のチャット / through: 渡した最後の記録。印より前に、渡していない発言があるときだけ）
 */
export const transcriptHandoffData = (prepared: Pick<TranscriptHandoff, "context" | "created">, { fromChatId, through }: { fromChatId?: number; through?: number } = {}): ChatEventDataOf<"transcript_handoff"> => ({
  context: prepared.context,
  ...(prepared.created.length ? { attachments: prepared.created } : {}),
  ...(fromChatId !== undefined ? { from_chat_id: fromChatId } : {}),
  ...(through !== undefined ? { through } : {}),
});

/**
 * 範囲の会話の記録を、新しい会話に渡す文にする（AI を替えて続ける・作業場所を移しても続けられない AI・巻き戻し・分岐・子チャットで写せないとき）。
 * 写して始めたチャットは、写した元のチャットの記録もさかのぼって入れる（transcriptSegments）。
 * 添付は中身を読まず場所だけ書き、長ければ全文をファイルに置いて直近の行だけを載せる。range.after があり、そのあとに会話がなければ、ないとだけ伝える
 */
export async function prepareTranscriptHandoff(sources: TranscriptSources, chatId: number, events: readonly ChatEvent[], range: TranscriptRange = {}): Promise<TranscriptHandoff> {
  const { files } = sources;
  const segments = transcriptSegments(chatId, events, range, (id) => sources.events.list(id));
  const paths = new Map<string, string | null>();
  const missing: TranscriptHandoff["missing"] = [];
  for (const e of segments.flatMap((s) => s.events)) {
    if (e.type !== "user") continue;
    for (const a of transcriptAttachments([e])) {
      const at = await files.locate(a);
      paths.set(a.id, at);
      if (!at) missing.push({ eventId: e.id, id: a.id, name: a.name });
    }
  }
  const lines = segmentLines(chatId, segments, paths);
  if (lines.length === 0) {
    const none = range.after ? `前回この AI と話したあと、Kickoff のチャット ${chatId} に新しい会話はありません。` : `Kickoff のチャット ${chatId} には、引き継ぐ会話がまだありません。`;
    return { context: none, created: [], missing };
  }
  const header = transcriptHeader(chatId, segments.some((s) => s.chatId !== chatId));
  const tail = inlineTail(lines);
  if (!tail.cut) return { context: [...header, ...tail.lines].join("\n"), created: [], missing };
  const full = await files.saveText(`chat-${chatId}-transcript-${lines.at(-1)!.eventId}.txt`, [...header, ...lines.map((l) => l.text)].join("\n"));
  const context = [
    ...header,
    `会話が長いので、全文をファイルに置きました: ${full.path}`,
    "ここには直近の部分だけを載せています。それより前で要るところは、そのファイルを読んでください。",
    ...tail.lines,
  ].join("\n");
  return { context, created: [full.attachment], missing };
}
