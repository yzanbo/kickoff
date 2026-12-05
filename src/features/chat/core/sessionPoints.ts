import type { ChatEvent } from "@shared/chat/chatEvent";
import { providerFeatureMissing } from "@shared/ai/types";
import type { AgentProvider } from "@/features/ai/core/index";
import { asInvalid, Invalid } from "@/foundation/core/errors";

/** 起点（会話を写せる時点）。index: その記録の位置（作業の終わり result か、作業場所を移した区切り workplace_moved） */
export interface ResumePoint {
  index: number;
  session_id: string;
  message_id?: string;
}

/**
 * 会話を写せる、いちばん近い起点（end より前。省けば最後まで）。巻き戻し・分岐・子チャットの起点。
 * 最後まで終わった作業の終わり（session_id があり、needMessage なら message_id もあるもの）だけを数え、止めた・失敗した作業の終わりは飛ばす
 * （最後のメッセージがセッションに残っていないことがある）。間にコンテキストの消去（context_cleared）・AI の切り替え（provider_switched）があれば、
 * それより前の会話はいまのセッションにないので undefined。間に作業場所を移した区切り（workplace_moved）があれば、それより前の起点は使わず、
 * 区切りが持つ移したあとの起点（新しいセッションに写した会話の、同じ発言）にする（なければ undefined）
 */
export function resumePointAt(events: readonly ChatEvent[], end: number, needMessage: boolean): ResumePoint | undefined {
  const pointOf = (index: number, sessionId: string | undefined, messageId: string | undefined): ResumePoint | undefined =>
    sessionId && (messageId || !needMessage) ? { index, session_id: sessionId, message_id: messageId } : undefined;
  for (let i = Math.min(end, events.length) - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === "context_cleared" || e.type === "provider_switched") return undefined;
    if (e.type === "workplace_moved") return pointOf(i, e.data.session_id, e.data.message_id);
    const point = e.type === "result" && e.data.status === "completed" ? pointOf(i, e.data.session_id, e.data.message_id) : undefined;
    if (point) return point;
  }
  return undefined;
}

/** 時点を指して写せる起点（session_id と message_id がある resumePointAt。作業場所を移すときの、移したあとの起点） */
export function resumePointBefore(events: readonly ChatEvent[], end = events.length): { session_id: string; message_id: string } | undefined {
  const point = resumePointAt(events, end, true);
  return point?.message_id ? { session_id: point.session_id, message_id: point.message_id } : undefined;
}

/**
 * index の記録（自分の発言）を送ったときのセッション（ファイルを戻すときの、ファイルの記録があるセッション）。
 * あとでコンテキストを消去していれば、消去の直前に使っていたセッション（なければ null）、消去していなければいまのセッション（current）
 */
export function sessionAt(events: ChatEvent[], index: number, current: string | null): string | null {
  const cleared = events.findIndex((e, i) => i > index && e.type === "context_cleared");
  if (cleared < 0) return current;
  for (let i = cleared - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === "init") return e.data.session_id;
  }
  return null;
}

/**
 * 起点（最後まで終わった作業の終わり）から会話を新しいセッションに分岐し、新しいセッションの ID を返す（巻き戻し・分岐・子チャット。continuation.ts の copyExactly）。
 * 分岐できない AI・分岐に失敗したら 400
 */
export async function forkFrom(provider: AgentProvider, point: { session_id: string; message_id: string }, cwd: string, opts?: { keep?: number }): Promise<string> {
  if (!provider.fork) throw new Invalid(providerFeatureMissing(provider.label, "fork"));
  return provider.fork(point.session_id, point.message_id, cwd, opts).catch(asInvalid);
}
