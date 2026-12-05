import { continuationAt, copyAbilityOf, copyExactly, keptBoundaries, prepareTranscriptHandoff, type ChatStoreDeps, type TranscriptFiles } from "@/features/chat/core/index";
import type { Chat } from "@shared/chat/types";
import type { ProviderId } from "@shared/settings/types";
import { Invalid } from "@/foundation/core/errors";
import type { AgentProvider } from "@/features/ai/core";

/**
 * チャットを、作業の終わり（result イベント）の時点から分岐する（「Fork chat from here」）。
 * その時点までの会話を新しいセッションに写し（写せなければ記録で引き継ぐ。決め方は chat の continuationAt）、新しいチャットにその時点までの記録を写す。
 * その時点より後に区切り（作業場所の移動・AI の切り替え）があれば、いまの AI・作業場所で動かし、区切りは起点と引き継ぎを外した写しを置く
 * （それより前の記録がどの AI・作業場所のものかを残す）。元のチャットは変えない。ファイルの変更は戻さない（作業場所は元のチャットと同じ）。
 * 最後まで終わった作業の終わりからだけ分岐できる（止めた・失敗した作業の最後のメッセージはセッションに残らないことがある）。分岐できない時点・写すのに失敗したら 400
 */
export async function forkChat(
  deps: { store: Pick<ChatStoreDeps, "chats" | "events" | "projects">; providers: Record<ProviderId, AgentProvider>; files: TranscriptFiles },
  chat: Chat,
  eventId: number,
  cwd: string,
): Promise<Chat> {
  const { store, providers } = deps;
  const events = store.events.list(chat.id);
  const index = events.findIndex((e) => e.id === eventId);
  const event = events[index];
  if (event?.type !== "result" || event.data.status !== "completed") throw new Invalid("この時点からは分岐できません");
  const provider = providers[chat.provider];
  const continuation = continuationAt(events, { end: index + 1, can: copyAbilityOf(provider), session: chat.session_id });
  const sessionId = continuation.kind === "fork" || continuation.kind === "copy" ? await copyExactly(provider, continuation, cwd) : null;
  const transcript = continuation.kind === "transcript" ? await prepareTranscriptHandoff({ files: deps.files, events: store.events }, chat.id, events, { through: continuation.through }) : null;

  const forked = store.chats.create({
    project_id: chat.project_id,
    provider: chat.provider,
    title: `${chat.title}（分岐）`,
    status: "completed",
    model: chat.model,
    effort: chat.effort,
    permission_mode: chat.permission_mode,
    fast_mode: chat.fast_mode,
    sandbox_enabled: chat.sandbox_enabled,
    edit_scope_enabled: chat.edit_scope_enabled,
    group_id: chat.group_id,
    worktree_path: chat.worktree_path,
  });
  store.events.copy(chat.id, forked.id, eventId);
  for (const boundary of keptBoundaries(events, index + 1)) store.events.add(forked.id, boundary);
  if (transcript) store.events.add(forked.id, { type: "transcript_handoff", context: transcript.context, ...(transcript.created.length ? { attachments: transcript.created } : {}) });
  store.events.add(forked.id, { type: "notice", message: `「${chat.title}」のこの時点から分岐しました（ファイルの変更は戻していません）` });
  return store.chats.update(forked.id, { session_id: sessionId, branch: chat.branch, context_window: chat.context_window });
}
