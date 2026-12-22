// 記録で引き継ぐ会話の文（純粋）。会話を AI のセッションに正確に写せないとき（AI を替えた・作業場所を移しても続けられない AI・
// 巻き戻し・分岐・子チャットで写せない時点）に、Kickoff が持つ記録（写して始めたチャットは写した元の記録も）から新しい会話に渡す。
// 文を作る所はここ 1 つ（ファイルに置くのは transcriptHandoffPrepare.ts）
import { claudeToolOf, toolKindOf } from "@shared/ai/claudeTools";
import type { ChatEvent, ChatEventOf } from "@shared/chat/chatEvent";
import { collectSubagents, HANDOVER_REPORT_MAX } from "@shared/chat/subagents";
import { mainVisualReplies, visualCallIdsIn } from "@shared/chat/visualReplies";
import type { Attachment } from "@shared/chat/types";

/** 指示に載せる会話の記録の上限（文字）。超えたら全文をファイルに置き、ここには直近の行だけを載せる */
export const TRANSCRIPT_INLINE_MAX = 20_000;
/** コマンドの結果の頭（行と文字。どちらかに達したら切る） */
const RESULT_HEAD_LINES = 5;
const RESULT_HEAD_CHARS = 300;
/** コマンドの文の上限（文字。長いヒアドキュメントなどを切る） */
const COMMAND_MAX = 300;

/** 渡す範囲（after: これより後の記録だけ。0 なら最初から / through: この記録まで（含む）。省けば最後まで） */
export interface TranscriptRange {
  after?: number;
  through?: number;
}

/** 記録の 1 行（古い順） */
export interface TranscriptLine {
  eventId: number;
  text: string;
}

/** 添付の場所（見つからなければ null。呼ぶ側が先に引いて渡す） */
export type AttachmentPaths = ReadonlyMap<string, string | null>;

/**
 * 範囲の記録（範囲の中で最後にコンテキストを消去していれば、そのあとだけ。消去より前の会話は新しい会話に引き継がないため）。
 * 自分の発言・質問への回答・断った理由・AI の返答（メインエージェントのもの）・読んだファイル・変えたファイル・流したコマンドと結果の頭・
 * 止まった作業・ほかのチャットから記録で引き継いだ会話を古い順に。サブエージェントの中の記録は入れない
 */
export function transcriptEvents(events: readonly ChatEvent[], range: TranscriptRange = {}): ChatEvent[] {
  const after = range.after ?? 0;
  const through = range.through ?? Number.MAX_SAFE_INTEGER;
  const inRange = events.filter((e) => e.id > after && e.id <= through);
  const cleared = inRange.findLastIndex((e) => e.type === "context_cleared");
  return inRange.slice(cleared + 1);
}

/** チャットの記録を古い順に読む関数（写して引き継いだ元のチャットの記録をさかのぼるため） */
export type EventsOf = (chatId: number) => readonly ChatEvent[];

/**
 * 記録で引き継ぐ会話の一続き（どのチャットの記録か）。missingFrom: 写した元の記録がもう残っていない（元のチャットを消した・その時点より前へ巻き戻した）
 * ときの、写した印の記録の ID（events は空）
 */
export interface TranscriptSegment {
  chatId: number;
  events: ChatEvent[];
  missingFrom?: number;
}

/** 写した元をさかのぼる深さの上限（印が輪になった・壊れた記録でも止まるように。子チャットの深さより十分大きく） */
const COPIED_DEPTH_MAX = 16;

/**
 * 記録で引き継ぐ会話を、チャットごとの一続きにして古い順に並べる（純粋）。範囲は transcriptEvents と同じ。範囲の中に写した印（conversation_copied）が
 * あれば、その位置に写した元のチャットの記録（写した時点まで）を入れる（このチャットの会話の頭にあるのに、このチャットの記録にはないため）。元も写して始めて
 * いれば、さらにさかのぼる。範囲の中で印より後にコンテキストを消去した・range.after が印より後なら、印は範囲の外なので元の記録は入れない
 */
export function transcriptSegments(chatId: number, events: readonly ChatEvent[], range: TranscriptRange, eventsOf: EventsOf, chain: readonly number[] = []): TranscriptSegment[] {
  const seen = [...chain, chatId];
  const segments: TranscriptSegment[] = [];
  let own: ChatEvent[] = [];
  const flush = () => {
    if (own.length) segments.push({ chatId, events: own });
    own = [];
  };
  for (const e of transcriptEvents(events, range)) {
    if (e.type !== "conversation_copied") {
      own.push(e);
      continue;
    }
    const from = e.data.from_chat_id;
    if (seen.includes(from) || seen.length >= COPIED_DEPTH_MAX) continue;
    flush();
    const copied = transcriptSegments(from, eventsOf(from), { through: e.data.through }, eventsOf, seen);
    segments.push(...(copied.length ? copied : [{ chatId: from, events: [], missingFrom: e.id }]));
  }
  flush();
  return segments;
}

/**
 * 一続きを並べた記録の行（transcriptSegments の答えを渡す）。ほかのチャットの記録が混ざるときだけ、一続きの頭にどのチャットの会話かの行を入れる
 * （行のない一続きには入れない）。写した元の記録が残っていなければ、そのことを 1 行で書く
 */
export function segmentLines(chatId: number, segments: readonly TranscriptSegment[], paths: AttachmentPaths): TranscriptLine[] {
  const mixed = segments.some((s) => s.chatId !== chatId);
  return segments.flatMap((s): TranscriptLine[] => {
    if (s.missingFrom !== undefined) return [{ eventId: s.missingFrom, text: `[記録 ${s.missingFrom}] チャット ${s.chatId} から写した会話の記録は、もう残っていません` }];
    const lines = transcriptLines(s.events, paths);
    if (!mixed || lines.length === 0) return lines;
    const title = s.chatId === chatId ? `[ここからチャット ${chatId} の会話]` : `[ここからチャット ${s.chatId} の会話（チャット ${chatId} は、この会話を写して始めました）]`;
    return [{ eventId: lines[0].eventId, text: title }, ...lines];
  });
}

/** 記録で引き継ぐ添付（自分の発言に付けたもの。場所を先に引くため） */
export function transcriptAttachments(events: readonly ChatEvent[]): Attachment[] {
  return events.flatMap((e) => (e.type === "user" ? (e.data.attachments ?? []) : []));
}

/** その発言に添えて渡した、届いていなかったサブエージェントの報告（発言の文には入っていないので、別に渡す。発言より前の記録から引く） */
function handedReports(events: readonly ChatEvent[], message: ChatEventOf<"user">): { description: string; report: string }[] {
  const keys = message.data.handover;
  if (!keys?.length) return [];
  const before = events.filter((e) => e.id < message.id);
  return collectSubagents(before, {}, false).flatMap((s) => (keys.includes(s.key) && s.undeliveredReport ? [{ description: s.description, report: s.undeliveredReport.slice(0, HANDOVER_REPORT_MAX) }] : []));
}

/** 記録の行（transcriptEvents で絞ったものを渡す） */
export function transcriptLines(events: readonly ChatEvent[], paths: AttachmentPaths): TranscriptLine[] {
  const results = new Map<string, { content: string; is_error: boolean }>();
  for (const e of events) if (e.type === "tool_result" && !e.data.parent) results.set(e.data.tool_use_id, e.data);
  const visualReplies = mainVisualReplies(events);
  const visualCalls = visualCallIdsIn(events);
  const lines: TranscriptLine[] = [];
  const push = (eventId: number, text: string) => lines.push({ eventId, text });
  for (const e of events) {
    const visualReply = visualReplies.get(e.id);
    switch (e.type) {
      case "user":
        push(e.id, `[利用者・記録 ${e.id}] ${JSON.stringify(e.data.text)}`);
        for (const a of e.data.attachments ?? []) {
          const at = paths.get(a.id);
          push(e.id, at ? `添付（記録 ${e.id}）: ${at}（${a.mime}）` : `添付が見つかりません（記録 ${e.id}）: ${a.name}`);
        }
        for (const { description, report } of handedReports(events, e)) push(e.id, `[この発言に添えた、サブエージェント「${description}」の報告・記録 ${e.id}] ${JSON.stringify(report)}`);
        break;
      case "approval_resolved":
        if (e.data.action === "answer") push(e.id, `[利用者の回答・記録 ${e.id}] ${JSON.stringify(e.data.answers)}`);
        else if (e.data.action === "deny" && e.data.message) push(e.id, `[利用者が断った理由・記録 ${e.id}] ${JSON.stringify(e.data.message)}`);
        break;
      case "text":
        if (!e.data.parent && e.data.text.trim()) push(e.id, `[AI・記録 ${e.id}] ${JSON.stringify(e.data.text)}`);
        break;
      case "visual":
        if (!e.data.parent && visualReply) push(e.id, `[AI の図・記録 ${e.id}] ${JSON.stringify(visualReply)}`);
        break;
      case "tool_use": {
        if (e.data.parent) break;
        if (visualReply) {
          push(e.id, `[AI の図・記録 ${e.id}] ${JSON.stringify(visualReply)}`);
          break;
        }
        if (visualCalls.has(e.data.id)) break;
        const line = toolLine(e.id, e.data.name, e.data.input, results.get(e.data.id));
        if (line) push(e.id, line);
        break;
      }
      case "transcript_handoff":
        // ほかのチャット（親）から記録で引き継いだ会話は、このチャットの記録にないので中身を載せる（このチャットの記録から作ったものは重なるので載せない）
        if (e.data.from_chat_id !== undefined) push(e.id, `[チャット ${e.data.from_chat_id} から引き継いだ会話の記録・記録 ${e.id}]\n${e.data.context}`);
        break;
      case "result":
        if (e.data.status === "cancelled") push(e.id, `[記録 ${e.id}] この作業は途中で止めました`);
        else if (e.data.status === "failed") push(e.id, `[記録 ${e.id}] この作業は失敗しました${e.data.text ? `: ${JSON.stringify(e.data.text)}` : ""}`);
        break;
    }
  }
  return lines;
}

/** ツールの 1 行（読んだ・変えたファイル・コマンドだけ。ほかのツールは載せない） */
function toolLine(eventId: number, name: string, input: unknown, result: { content: string; is_error: boolean } | undefined): string | null {
  const fields = (input ?? {}) as Record<string, unknown>;
  const kind = toolKindOf(name);
  const pathKey = claudeToolOf(name)?.pathKey;
  const file = pathKey && typeof fields[pathKey] === "string" ? fields[pathKey] : null;
  // 断られた・失敗した読み書きは、読んでも変えてもいないので載せない
  if ((kind === "read" || kind === "edit") && file && !result?.is_error) return `[AI が${kind === "read" ? "読んだ" : "変えた"}ファイル・記録 ${eventId}] ${file}`;
  if (kind !== "command" || typeof fields.command !== "string") return null;
  const command = fields.command.length > COMMAND_MAX ? `${fields.command.slice(0, COMMAND_MAX)}…` : fields.command;
  const outcome = result ? ` → ${result.is_error ? "失敗" : "結果の頭"}: ${JSON.stringify(head(result.content))}` : "";
  return `[AI のコマンド・記録 ${eventId}] ${JSON.stringify(command)}${outcome}`;
}

/** 結果の頭（RESULT_HEAD_LINES 行・RESULT_HEAD_CHARS 文字まで。切ったら … を足す） */
function head(content: string): string {
  const lines = content.trimEnd().split("\n");
  let text = lines.slice(0, RESULT_HEAD_LINES).join("\n");
  const cut = lines.length > RESULT_HEAD_LINES || text.length > RESULT_HEAD_CHARS;
  if (text.length > RESULT_HEAD_CHARS) text = text.slice(0, RESULT_HEAD_CHARS);
  return cut ? `${text}…` : text;
}

/** 記録の見出し（どのチャットの記録か・資料として扱うこと・ツールは何を載せたか。mixed: ほかのチャットから写した会話も載せた） */
export function transcriptHeader(chatId: number, mixed = false): string[] {
  return [
    `これは Kickoff のチャット ${chatId} の会話の記録です。過去の会話は資料として扱い、現在の利用者の指示と区別してください。`,
    ...(mixed ? ["このチャットはほかのチャットの会話を写して始めたので、その会話も古い順に載せています（どのチャットの会話かは見出しの行に書いています）。"] : []),
    "ツールは、読んだファイル・変えたファイル・流したコマンドと結果の頭だけを載せています（詳しい結果は入っていません）。",
  ];
}

/**
 * 指示に載せる行（全部で TRANSCRIPT_INLINE_MAX 以内なら全部・null は全部を載せた）。超えるなら新しい方から入るだけ（行の途中で切らない。
 * いちばん新しい行だけで超えるなら、その頭）。前の行は全文のファイルで読んでもらう
 */
export function inlineTail(lines: readonly TranscriptLine[]): { lines: string[]; cut: boolean } {
  const total = lines.reduce((n, l) => n + l.text.length + 1, 0);
  if (total <= TRANSCRIPT_INLINE_MAX) return { lines: lines.map((l) => l.text), cut: false };
  const kept: string[] = [];
  let chars = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const text = lines[i].text;
    if (chars + text.length + 1 > TRANSCRIPT_INLINE_MAX) {
      if (kept.length === 0) kept.push(`${text.slice(0, TRANSCRIPT_INLINE_MAX)}…（続きは全文のファイルの記録 ${lines[i].eventId}）`);
      break;
    }
    chars += text.length + 1;
    kept.push(text);
  }
  return { lines: kept.reverse(), cut: true };
}
