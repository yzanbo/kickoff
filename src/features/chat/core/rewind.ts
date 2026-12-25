import type { ChatRunner } from "@/features/chat/core/run/runner";
import type { ChatStoreDeps, SessionCopyStores } from "./stores";
import type { ChatEvent } from "@shared/chat/chatEvent";
import type { FileRestorePlan } from "@shared/chat/fileRestore";
import type { Chat, RunOptionsPatch } from "@shared/chat/types";
import type { ProviderId } from "@shared/settings/types";
import { Invalid } from "@/foundation/core/errors";
import { continuationAt, copyPlanOf, keptBoundaries, prepareContinuation } from "./continuation";
import { transcriptHandoffData, type TranscriptFiles } from "./transcriptHandoffPrepare";
import type { ChatAttachments, ProviderHandoffPort } from "./ports";
import type { AgentProvider } from "@/features/ai/core";
import type { FileSnapshots } from "./snapshots/fileSnapshots";

type RewindDeps = {
  store: Pick<ChatStoreDeps, "chats" | "events" | "projects" | SessionCopyStores>;
  runner: ChatRunner;
  providers: Record<ProviderId, AgentProvider>;
  /** 記録で引き継ぐ文の長文を置く添付の API（確かめ直しで断ったら、置いたものを消す） */
  files: TranscriptFiles & Pick<ChatAttachments, "discard">;
  /** 消した記録まで引き継いだ、離れた AI のセッションの覚えを捨てる関数（providerSwitch が実装する。なければ覚えがない） */
  providerHandoff?: Pick<ProviderHandoffPort, "rewound">;
  /** ファイルの控え（取らない設定なら null で、ファイルは戻せない） */
  fileSnapshots: FileSnapshots | null;
};

/** ファイルを戻す指定（ほかから変わったファイルのうち戻すもの = 絶対パス） */
export interface FileRestoreInput {
  changedElsewhere: readonly string[];
}

/**
 * チャットを、自分の発言（user イベント）の手前まで巻き戻して、書き直した文で送り直す。
 * その発言の手前までの会話は、写せるなら写し（その発言より前の、いちばん近い作業の終わりから分岐・会話の最後なら丸ごと）、写せなければ記録で引き継ぐ
 * （区切りより前の発言・時点を指して写せない AI。決め方は continuationAt）。引き継ぐ会話がなければセッションを空にして最初から。
 * その発言から後ろの記録を消し（区切りは起点と引き継ぎを外した写しを置き直す）、ふつうの送信と同じ流れで送る。添付は元の発言のものを引き継ぐ。
 * restoreFiles なら、写す前にファイルもその発言を送る前の状態に戻す（Kickoff の控えから。どの AI でも・区切りより前の発言でも）。
 * 写している間も作業中に数え（withIdleChat）、確かめ直しで断ったら記録を消さない。作業中なら 409、巻き戻せない発言・ファイルを戻せないなら 400
 */
export async function rewindChat(deps: RewindDeps, chat: Chat, input: { eventId: number; text: string; options: RunOptionsPatch; cwd: string; restoreFiles?: FileRestoreInput }): Promise<Chat> {
  const { store, runner, providers } = deps;
  runner.requireNoWork(chat.id, "巻き戻し");
  const events = store.events.list(chat.id);
  const index = events.findIndex((e) => e.id === input.eventId);
  const target = events[index];
  if (target?.type !== "user") throw new Invalid("自分の発言のところからだけ巻き戻せます");
  const attachments = target.data.attachments ?? [];
  if (!input.text && attachments.length === 0) throw new Invalid("メッセージか添付ファイルが必要です");
  const provider = providers[chat.provider];
  // 写すのに AI の CLI を動かす AI は、プロジェクトの信頼の門を通るときだけ写す（通らなければ記録で引き継ぎ、送り直す指示は門が送信待ちに留める）
  const plan = copyPlanOf(provider, runner.trustOf(chat));
  const continuation = continuationAt(events, { end: index, can: plan.can, session: chat.session_id });
  // 消すのは、巻き戻す前からあった送信待ちだけ（会話を写している間に送られた指示は、受け取ったと答えているので残す）
  const queuedBefore = runner.queueState(chat.id).messages.map((m) => m.id);

  return runner.withIdleChat(
    chat.id,
    "send",
    "巻き戻し",
    async ({ still, release }) => {
      // ファイルも戻す（写すのに失敗しても、戻したファイルはそのまま。会話より先に戻すのは、戻せなければ記録を消さずに断るため）
      const restored = input.restoreFiles ? await restoreFiles(deps, chat, events, index, { cwd: input.cwd, apply: input.restoreFiles }) : undefined;
      const { sessionId, transcript } = await prepareContinuation({ provider, store, projectId: chat.project_id, sources: { files: deps.files, events: store.events } }, chat.id, events, continuation, input.cwd, plan.stoppedMcps);
      try {
        // 写している間に状態が変わっていたら、記録を消さずにやめる
        still();
      } catch (e) {
        if (transcript?.created.length) await deps.files.discard(transcript.created.map((a) => a.id)).catch(() => {});
        throw e;
      }
      release();
      runner.removeQueued(chat.id, queuedBefore);
      store.events.deleteFrom(chat.id, target.id);
      deps.providerHandoff?.rewound(chat.id, target.id);
      for (const boundary of keptBoundaries(events, index)) store.events.add(chat.id, boundary);
      // コンテキストの大きさは、次の応答まで分からない
      store.chats.update(chat.id, { session_id: sessionId, context_tokens: null });
      if (transcript) store.events.add(chat.id, { type: "transcript_handoff", ...transcriptHandoffData(transcript) });
      // 消した記録の中に制限変更があり会話を引き継ぐなら、巻き戻し後の会話が古い制限の前提を持たないようお知らせへ引き継ぐ
      const restrictionsChanged = continuation.kind !== "fresh" && events.slice(index).some((e) => e.type === "notice" && e.data.restrictions_changed === true);
      const notice = store.events.add(chat.id, {
        type: "notice",
        message: restored
          ? `この発言から巻き戻して送り直しました（ファイルもこの発言を送る前の状態に戻しました: ${restoredSummary(restored)}）`
          : "この発言から巻き戻して送り直しました（ファイルの変更は戻していません）",
        ...(restrictionsChanged ? { restrictions_changed: true } : {}),
      });
      // 消した記録から聞いた子チャットは、このお知らせの下に置く（子チャットは消さない）
      store.chats.reanchorChildren(chat.id, target.id, notice.id);
      const sent = await runner.message(chat.id, { text: input.text, options: input.options, attachments }, { fromUser: true });
      // すぐ始まらずに送信待ちへ入ったら、写している間に送られた指示より先に送る（書き直した発言の続きとして送られたものなので）
      const rows = sent.queue.messages;
      if (sent.result === "queued" && rows.length > 1) await runner.queue(chat.id, [{ op: "move", ids: [rows[rows.length - 1].id], to: "top" }]);
      return sent.chat;
    },
    { check: false, conflict: "作業中のチャットは巻き戻しできません。終わってから（または中断してから）行ってください" },
  );
}

/** 戻したファイル（「2 個のファイル: README.md、a.ts」。多ければ頭の 5 個） */
export function restoredSummary(r: Pick<FileRestorePlan, "files">): string {
  const names = r.files.map((f) => f.name.slice(f.name.lastIndexOf("/") + 1));
  if (names.length === 0) return "変わったファイルはありませんでした";
  return `${names.length} 個のファイル: ${names.slice(0, 5).join("、")}${names.length > 5 ? " ほか" : ""}`;
}

/**
 * ファイルを、自分の発言を送る前の状態に戻す（会話はそのまま）。apply を省けば戻さずに、戻すファイル・ほかから変わったファイル・控えなかったファイルの一覧を返す。
 * 戻すのは Kickoff がその発言からの作業の始めと終わりに取った控えで、作業のあいだに変わったファイルだけ（どの AI でも。コマンドで変えたものも）。
 * 戻したら、チャットにお知らせを残す。作業中なら 409、戻せない発言（控えがない）なら 400
 */
export async function rewindFiles(deps: RewindDeps, chat: Chat, input: { eventId: number; cwd: string; apply?: FileRestoreInput }): Promise<FileRestorePlan> {
  deps.runner.requireNoWork(chat.id, "巻き戻し");
  const events = deps.store.events.list(chat.id);
  const result = await restoreFiles(deps, chat, events, events.findIndex((e) => e.id === input.eventId), input);
  if (input.apply) deps.store.events.add(chat.id, { type: "notice", message: `ファイルを、この発言を送る前の状態に戻しました（${restoredSummary(result)}。会話はそのまま）` });
  return result;
}

/** events[index] の自分の発言を送る前の状態にファイルを戻す（rewindFiles の中身。作業中かは呼ぶ側が確かめる） */
async function restoreFiles(deps: RewindDeps, chat: Chat, events: ChatEvent[], index: number, input: { cwd: string; apply?: FileRestoreInput }): Promise<FileRestorePlan> {
  const target = events[index];
  if (target?.type !== "user") throw new Invalid("自分の発言のところからだけ戻せます");
  if (!deps.fileSnapshots) throw new Invalid("ファイルの控えを取っていないため、ファイルは戻せません");
  const at = { id: target.id, message_uuid: target.data.message_uuid };
  if (!input.apply) return deps.fileSnapshots.preview(chat.id, at, input.cwd);
  return deps.fileSnapshots.restore(chat.id, at, input.cwd, { include: input.apply.changedElsewhere, projectId: chat.project_id });
}
