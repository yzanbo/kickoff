// 記録で引き継ぐ文を用意する（添付の場所を引き、長ければ全文を添付の置き場（どの AI からも読める）に置く）。文の形は transcriptHandoff.ts
import type { ChatEvent } from "@shared/chat/chatEvent";
import type { FileAttachment } from "@shared/chat/types";
import type { ChatAttachments } from "./ports";
import { inlineTail, transcriptAttachments, transcriptEvents, transcriptHeader, transcriptLines, type TranscriptRange } from "./transcriptHandoff";

/** 記録で引き継ぐ文に使う添付の口 */
export type TranscriptFiles = Pick<ChatAttachments, "saveText" | "locate">;

export interface TranscriptHandoff {
  /** 新しい会話に送る指示に添える文 */
  context: string;
  /** 全文のファイル（長いときだけ）。呼ぶ側が区切りの記録に付けて残す（片付けは添付と同じ。どこからも使われなくなったら消える） */
  created: FileAttachment[];
  /** 見つからなかった添付 */
  missing: { eventId: number; id: string; name: string }[];
}

/**
 * 範囲の会話の記録を、新しい会話に渡す文にする（AI を替えて続ける・作業場所を移しても続けられない AI・巻き戻し・分岐・子チャットで写せないとき）。
 * 添付は中身を読まず場所だけ書き、長ければ全文をファイルに置いて直近の行だけを載せる。range.after があり、そのあとに会話がなければ、ないとだけ伝える
 */
export async function prepareTranscriptHandoff(files: TranscriptFiles, chatId: number, events: readonly ChatEvent[], range: TranscriptRange = {}): Promise<TranscriptHandoff> {
  const scoped = transcriptEvents(events, range);
  const paths = new Map<string, string | null>();
  const missing: TranscriptHandoff["missing"] = [];
  for (const e of scoped) {
    if (e.type !== "user") continue;
    for (const a of transcriptAttachments([e])) {
      const at = await files.locate(a);
      paths.set(a.id, at);
      if (!at) missing.push({ eventId: e.id, id: a.id, name: a.name });
    }
  }
  const lines = transcriptLines(scoped, paths);
  if (lines.length === 0) {
    const none = range.after ? `前回この AI と話したあと、Kickoff のチャット ${chatId} に新しい会話はありません。` : `Kickoff のチャット ${chatId} には、引き継ぐ会話がまだありません。`;
    return { context: none, created: [], missing };
  }
  const header = transcriptHeader(chatId);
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
