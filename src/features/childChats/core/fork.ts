import { continuationAt, copyPlanOf, keptBoundaries, prepareContinuation, transcriptHandoffData, type ChatRunPort, type ChatStoreDeps, type SessionCopyStores, type TranscriptFiles } from "@/features/chat/core/index";
import type { Chat } from "@shared/chat/types";
import type { ProviderId } from "@shared/settings/types";
import { Invalid } from "@/foundation/core/errors";
import type { AgentProvider } from "@/features/ai/core";

/**
 * チャットを、作業の終わり（result イベント）の時点から分岐する（「Fork chat from here」）。
 * その時点までの会話を新しいセッションに写し（写せなければ記録で引き継ぐ。決め方は chat の continuationAt）、新しいチャットにその時点までの記録を写す。
 * その時点より後に区切り（作業場所の移動・AI の切り替え）があれば、いまの AI・作業場所で動かし、区切りは起点と引き継ぎを外した写しを置く
 * （それより前の記録がどの AI・作業場所のものかを残す）。元のチャットは変えない。ファイルの変更は戻さない（作業場所は元のチャットと同じ）。
 * 最後まで終わった作業の終わりからだけ分岐できる（止めた・失敗した作業の最後のメッセージはセッションに残らないことがある）。分岐できない時点・写すのに失敗したら 400。
 * 写すのに AI の CLI を動かす AI は、プロジェクトの信頼の門を通るときだけ写す（通らなければ記録で引き継ぐ。chat の copyPlanOf）
 */
export async function forkChat(
  deps: { store: Pick<ChatStoreDeps, "chats" | "events" | "projects" | SessionCopyStores>; runner: Pick<ChatRunPort, "trustOf">; providers: Record<ProviderId, AgentProvider>; files: TranscriptFiles },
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
  const plan = copyPlanOf(provider, deps.runner.trustOf(chat));
  const continuation = continuationAt(events, { end: index + 1, can: plan.can, session: chat.session_id });
  const { sessionId, transcript } = await prepareContinuation({ provider, store, projectId: chat.project_id, sources: { files: deps.files, events: store.events } }, chat.id, events, continuation, cwd, plan.stoppedMcps);

  const forked = store.chats.create({
    project_id: chat.project_id,
    provider: chat.provider,
    title: `${chat.title}（分岐）`,
    status: "completed",
    model: chat.model,
    effort: chat.effort,
    permission_mode: chat.permission_mode,
    fast_mode: chat.fast_mode,
    auto_compact_tokens: chat.auto_compact_tokens,
    sandbox_enabled: chat.sandbox_enabled,
    edit_scope_enabled: chat.edit_scope_enabled,
    group_id: chat.group_id,
    worktree_path: chat.worktree_path,
  });
  store.events.copy(chat.id, forked.id, eventId);
  for (const boundary of keptBoundaries(events, index + 1)) store.events.add(forked.id, boundary);
  if (transcript) store.events.add(forked.id, { type: "transcript_handoff", ...transcriptHandoffData(transcript) });
  // 分岐点より後に制限変更があった場合、分岐先の会話内容は変更前の前提を持つため最初のお知らせで引き継ぐ
  const restrictionsChanged = events.slice(index + 1).some((e) => e.type === "notice" && e.data.restrictions_changed === true);
  store.events.add(forked.id, {
    type: "notice",
    message: `「${chat.title}」のこの時点から分岐しました（ファイルの変更は戻していません）`,
    ...(restrictionsChanged ? { restrictions_changed: true } : {}),
  });
  const { context_window, context_auto_compact_window, context_auto_compact_threshold, context_auto_compact_enabled } = chat;
  return store.chats.update(forked.id, { session_id: sessionId, branch: chat.branch, context_window, context_auto_compact_window, context_auto_compact_threshold, context_auto_compact_enabled });
}
