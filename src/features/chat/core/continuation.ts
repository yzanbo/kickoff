// 巻き戻し・分岐・子チャットで、ある時点までの会話を新しい会話にどう引き継ぐか。そのまま写せるときは写し（時点を指す fork・丸ごとの copySession）、
// 写せなければ Kickoff の記録で引き継ぐ（文は transcriptHandoff*.ts）。決め方は純粋な continuationAt 1 つ（AI の名前でなく写し方で分ける）
import type { ChatEvent, ChatEventData } from "@shared/chat/chatEvent";
import { isBoundaryEvent } from "@shared/chat/boundaries";
import { providerFeatureMissing } from "@shared/ai/types";
import { SessionMissingError, type AgentProvider, type ProjectMcpRef } from "@/features/ai/core/index";
import { asInvalid, Invalid } from "@/foundation/core/errors";
import { tx } from "@/foundation/core/db/tx";
import type { TrustCheck } from "./ports";
import { forkFrom, resumePointAt } from "./sessionPoints";
import type { ChatStoreDeps, SessionCopyStores } from "./stores";
import { prepareTranscriptHandoff, type TranscriptHandoff, type TranscriptSources } from "./transcriptHandoffPrepare";

/** 時点までの会話を新しい会話に引き継ぐ手段 */
export type Continuation =
  /** 引き継ぐ会話がない（最初から） */
  | { kind: "fresh" }
  /** 時点を指して会話を写す（provider.fork。through: 写す最後の記録 = 起点の ID） */
  | { kind: "fork"; point: { session_id: string; message_id: string }; through: number }
  /** 会話を丸ごと写す（provider.copySession。写す会話の最後が時点のときだけ。through: 写す最後の記録 = 起点の ID） */
  | { kind: "copy"; session_id: string; through: number }
  /** 会話の記録で引き継ぐ（through: 渡す最後の記録の ID） */
  | { kind: "transcript"; through: number };

/** AI の写し方（fork: 時点を指して写せる / copy: 丸ごと写せる） */
export interface CopyAbility {
  fork: boolean;
  copy: boolean;
}

/** いま会話を写す手段（can: 写し方。stoppedMcps: 写すときに起動させない作業場所の MCP） */
export interface CopyPlan {
  can: CopyAbility;
  stoppedMcps: ProjectMcpRef[];
}

/**
 * いま会話を写す手段。trust は、写すときに AI を動かす作業場所での、プロジェクトの信頼の門の答え（ChatRunPort.trustOf）。
 * 会話記録のファイルを書くだけで写す AI（copiesFilesOnly）のほかは、写すのに AI の CLI を作業場所で動かし、作業を始めるのと同じく作業場所の設定
 * （MCP サーバー・フック）を読むので、門を通るときだけ写し、作業と同じ MCP を止める（通らなければ、写せない AI と同じく記録で引き継ぐ）
 */
export function copyPlanOf(provider: AgentProvider, trust: TrustCheck): CopyPlan {
  const can: CopyAbility = { fork: Boolean(provider.fork), copy: Boolean(provider.copySession) };
  if (provider.copiesFilesOnly) return { can, stoppedMcps: [] };
  return trust.hold ? { can: { fork: false, copy: false }, stoppedMcps: [] } : { can, stoppedMcps: trust.stopped };
}

/**
 * events[0..end) の会話を、新しい会話にどう引き継ぐか（純粋）。session: その会話を持つチャットのいまのセッション。
 * - 引き継ぐ会話がない（範囲の中の最後のコンテキストの消去より後に、発言・返答・ほかのチャットから写した印・記録で引き継いだ記録がない）: fresh
 * - end より後に区切り（作業場所の移動・AI の切り替え）がある: transcript（時点のセッションは元の作業場所の・ほかの AI の会話で、いまの作業場所・AI では続けられない）
 * - 起点（resumePointAt）があり、時点を指して写せる AI: fork（起点より後の止めた・失敗した作業は写らない。前からの決まり）
 * - 丸ごと写せる AI で、起点がいまのセッションの最後（起点より後に発言がない = セッションにそれより後のやり取りがない）: copy
 * - そのほか（起点がない・区切りのあとに終わった作業がない・丸ごとしか写せず起点より後にやり取りがある）: transcript
 */
export function continuationAt(events: readonly ChatEvent[], at: { end: number; can: CopyAbility; session: string | null }): Continuation {
  const stop = Math.min(at.end, events.length);
  const scope = events.slice(0, stop);
  const cleared = scope.findLastIndex((e) => e.type === "context_cleared");
  const talked = scope
    .slice(cleared + 1)
    .some((e) => e.type === "user" || e.type === "text" || e.type === "conversation_copied" || (e.type === "transcript_handoff" && e.data.from_chat_id !== undefined));
  if (!talked) return { kind: "fresh" };
  const transcript: Continuation = { kind: "transcript", through: scope[stop - 1].id };
  if (events.slice(stop).some(isBoundaryEvent)) return transcript;
  if (at.can.fork) {
    const point = resumePointAt(events, stop, true);
    if (point?.message_id) return { kind: "fork", point: { session_id: point.session_id, message_id: point.message_id }, through: events[point.index].id };
  }
  if (at.can.copy) {
    const point = resumePointAt(events, stop, false);
    if (point && point.session_id === at.session && !events.slice(point.index + 1).some((e) => e.type === "user")) return { kind: "copy", session_id: point.session_id, through: events[point.index].id };
  }
  return transcript;
}

/** いまの作業より前に終わったところまで（events の終わりの位置。作業中なら、その作業を始めた発言の手前。子チャットが引き継ぐ範囲） */
export function settledEnd(events: readonly ChatEvent[]): number {
  const lastResult = events.findLastIndex((e) => e.type === "result");
  const open = events.findIndex((e, i) => i > lastResult && e.type === "user");
  return open < 0 ? events.length : open;
}

/**
 * events[from..] にある区切りを、起点と引き継ぎを外した写しにする（区切りより前へ巻き戻した・分岐したとき、残す記録の後ろに置き直す）。
 * 区切りは、それより前の記録がどの AI・どの作業場所のものか（画面の AI の印・画像を開く場所）を決めるので消さない。
 * 起点（session_id・message_id）は消した会話の時点を指すので外し、引き継ぎの文は新しい記録での引き継ぎに替わるので外す
 */
export function keptBoundaries(events: readonly ChatEvent[], from: number): ChatEventData[] {
  return events.slice(from).flatMap((e): ChatEventData[] => {
    if (e.type === "provider_switched") return [{ type: "provider_switched", from: e.data.from, to: e.data.to }];
    if (e.type !== "workplace_moved") return [];
    const { session_id: _session, message_id: _message, handoff_context: _context, handoff_attachments: _attachments, ...kept } = e.data;
    return [{ type: "workplace_moved", ...kept }];
  });
}

/** 会話を写すのに使うもの（projectId は写す元のチャットのプロジェクト） */
export interface SessionCopier {
  provider: AgentProvider;
  store: Pick<ChatStoreDeps, SessionCopyStores>;
  projectId: number;
}

/**
 * 決めた手段（fork・copy）で会話を写し、新しいセッションの ID を返す。写せない AI・写すのに失敗したら 400（写す元の会話がもうなければ SessionMissingError）。
 * 写した会話には写し元を覚え（写した会話が残る間は写し元を片付けない。sessions/sessionUse.ts）、会話そのものも覚える（チャットに付ける前に落ちても片付けが拾う）。
 * 会話を写す所は、写し元を覚え忘れないよう、どれもここを通す。
 * stoppedMcps は copyPlanOf の止める MCP（時点を指して写す AI に渡す。丸ごと写す AI は 1 つずつ止められないので、門を通るときは止めるものがない）
 */
export async function copyExactly({ provider, store, projectId }: SessionCopier, c: Extract<Continuation, { kind: "fork" | "copy" }>, cwd: string, opts?: { keep?: number; stoppedMcps?: readonly ProjectMcpRef[] }): Promise<string> {
  const source = c.kind === "fork" ? c.point.session_id : c.session_id;
  const copy = async (): Promise<string> => {
    if (c.kind === "fork") return forkFrom(provider, c.point, cwd, opts);
    if (!provider.copySession) throw new Invalid(providerFeatureMissing(provider.label, "fork"));
    return provider.copySession(source, cwd).catch(asInvalid);
  };
  return store.sessionUse.whileCopying(source, async () => {
    const made = await copy();
    tx(store.db, () => {
      store.sessionSources.add(made, { source_id: source, source_provider: provider.id, source_cwd: cwd });
      store.agentSessions.remember({ session_id: made, provider: provider.id, project_id: projectId, cwd });
    });
    return made;
  });
}

/**
 * 決めた手段で、時点までの会話を新しい会話に引き継ぐ用意をする（巻き戻し・分岐）。fork・copy は写した新しいセッションの ID、
 * transcript は記録で引き継ぐ文（chatId のチャットの記録から作る）、fresh はどちらも null。写す元の会話が AI の側にもうなければ、同じ時点までを記録で引き継ぐ。
 * ほかの理由で写すのに失敗したら 400。stoppedMcps は copyPlanOf の止める MCP
 */
export async function prepareContinuation(
  deps: SessionCopier & { sources: TranscriptSources },
  chatId: number,
  events: readonly ChatEvent[],
  c: Continuation,
  cwd: string,
  stoppedMcps: readonly ProjectMcpRef[] = [],
): Promise<{ sessionId: string | null; transcript: TranscriptHandoff | null }> {
  if (c.kind === "fresh") return { sessionId: null, transcript: null };
  if (c.kind !== "transcript") {
    try {
      return { sessionId: await copyExactly(deps, c, cwd, { stoppedMcps }), transcript: null };
    } catch (e) {
      if (!(e instanceof SessionMissingError)) throw e;
    }
  }
  return { sessionId: null, transcript: await prepareTranscriptHandoff(deps.sources, chatId, events, { through: c.through }) };
}
