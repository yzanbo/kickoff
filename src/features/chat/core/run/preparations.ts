// 殻の受け手のうち、作業を動かす前の長い準備（新しいチャット・親の会話を写す・AI の切り替えと引き継ぎ）と、AI が予約した移動の取り消し（作業場所の移動は workplaceMove が withIdleChat を呼ぶ）
import { randomUUID } from "node:crypto";
import type { TurnRequest } from "@/features/chat/core/run/turn/contributor";
import { createChat, createQueuedChat, followupPrompt, type StartChatInput } from "@/features/chat/core/input";
import { prepareTranscriptHandoff, transcriptHandoffData } from "@/features/chat/core/transcriptHandoffPrepare";
import { holdOf, queuePaused } from "@/features/chat/core/run/machine/state";
import { recordEvent } from "./record";
import { Conflict } from "@/foundation/core/errors";
import { errorMessage } from "@shared/foundation/errors";
import { providerCan } from "@shared/ai/providers";
import type { ProviderId } from "@shared/settings/types";
import type { Chat } from "@shared/chat/types";
import type { RunShell } from "./shell";
import type { ChatRun } from "./chatRun";
import { withIdleChat } from "./idle";
import { imagesOf } from "./turnStart";
import type { TurnEndTasks } from "@/features/chat/core/turnEnd";
import type { PlannedMove } from "@/features/chat/core/reservedMover";
import type { MoveReservation } from "@shared/chat/reservation";

export function preparations(shell: RunShell, turnEnds: TurnEndTasks) {
  const { deps, runs } = shell;
  const { store } = deps;

  /**
   * 親の会話を写してから動かす（子チャット）。写す間（親の記録が大きいと数十秒）も作業中として数え（送る準備 inherit）、画面には
   * ChatLive の preparing_for（inherit）で「親の会話を引き継いでいます」を出す（写し終えるのを待たずに子チャットを作り、送った発言と作業中の行を出す）。
   * この間の「いま」は預かり、動かし始めたらその作業に伝える。止めたら、写し終えたところで動かさずに中断で終える。
   * 写せなければ、写すはずだった会話を記録で引き継いで動かす（handOffUncopied）
   */
  const inheritThenExecute = (chatId: number, prepare: () => Promise<string>, item: TurnRequest) => {
    const run = runs.get(chatId);
    shell.dispatch(chatId, { type: "begin", why: "inherit" });
    void (async () => {
      let sessionId: string | null = null;
      try {
        sessionId = await prepare();
      } catch (e) {
        if (store.chats.get(chatId)) await handOffUncopied(chatId, run, errorMessage(e));
      }
      // 写している間にチャットを消した・アプリを終える
      if (!store.chats.get(chatId) || shell.shuttingDown) {
        if (runs.peek(chatId)) shell.dispatch(chatId, { type: "prepared" });
        return;
      }
      if (sessionId) store.chats.update(chatId, { session_id: sessionId });
      void shell.execute(chatId, item, "message", null);
    })();
  };

  /**
   * 写せなかった会話を記録で引き継ぐ（写せない時点と同じ。写して始める印 conversation_copied までのこのチャットの記録から作り、印が写した元の記録をさかのぼる）。
   * 記録は最初の発言のあとに残り、新しい会話で作業が最後まで終わるまで添える。印・添付の API がない・用意できなければ、引き継がずに始める
   */
  const handOffUncopied = async (chatId: number, run: ChatRun, reason: string) => {
    const events = store.events.list(chatId);
    const copied = events.find((e) => e.type === "conversation_copied");
    const files = deps.attachments;
    const prepared = copied && files ? await prepareTranscriptHandoff({ files, events: store.events }, chatId, events, { through: copied.id }).catch(() => null) : null;
    if (!store.chats.get(chatId)) {
      if (prepared?.created.length) await files?.discard(prepared.created.map((a) => a.id)).catch(() => {});
      return;
    }
    if (!prepared) {
      recordEvent(store, run, { type: "notice", message: `親の会話を引き継げませんでした（${reason}）。会話を引き継がずに始めます` });
      return;
    }
    recordEvent(store, run, { type: "transcript_handoff", ...transcriptHandoffData(prepared, { through: copied?.id }) });
    recordEvent(store, run, { type: "notice", message: `親の会話をそのまま写せなかったので（${reason}）、会話の記録で引き継いで始めます` });
  };

  /** 発言を残さずにチャットを作り、上の機能の準備（タスクにつなぐなど）を済ませる。準備ができなくてもチャットは残す（何ができなかったかは会話に残す） */
  const createWaiting = async (input: StartChatInput): Promise<Chat> => {
    const chat = await createQueuedChat(deps, input);
    prepareWaiting(input, chat);
    return chat;
  };

  const prepareWaiting = (input: StartChatInput, chat: Chat) => {
    try {
      input.beforeRun?.(chat, { queued: true });
    } catch (e) {
      recordEvent(store, runs.get(chat.id), { type: "notice", message: `始める前の準備ができませんでした（${errorMessage(e)}）` });
    }
  };

  /**
   * プロジェクトの信頼で始められない新しいチャット: チャットを作り、最初の依頼を送信待ちに置いてから、送信待ちの次を送る（信頼で始められなければ残り、
   * 答えを待つ理由なら回答待ち。信頼したら送る）。親の会話を写すなら、写すのを先に済ませる（作業は始めない。送るとき、その続きから始める）。
   * 写す手順は、写すのに AI の CLI を動かすなら、写す作業場所で信頼の門を通ったときだけ呼ぶ側が渡す（continuation.ts の copyPlanOf）
   */
  const startQueued = async (input: StartChatInput): Promise<Chat> => {
    const chat = await createWaiting(input);
    // 信頼を見直さずに入れる（見直すのは送るとき 1 回にし、作ったときと答えが変わっても順が崩れないように）
    shell.dispatch(chat.id, {
      type: "send",
      when: "later",
      hold: true,
      message: { text: input.prompt, options: {}, attachments: input.attachments ?? [], marks: {}, ...(input.gate ? { gate: input.gate } : {}) },
    });
    const { prepareSession } = input;
    if (!prepareSession) {
      shell.dispatch(chat.id, { type: "send_next" });
      return store.chats.get(chat.id) ?? chat;
    }
    shell.dispatch(chat.id, { type: "begin", why: "inherit" });
    void (async () => {
      try {
        const sessionId = await prepareSession();
        if (store.chats.get(chat.id)) store.chats.update(chat.id, { session_id: sessionId });
      } catch (e) {
        if (store.chats.get(chat.id)) await handOffUncopied(chat.id, runs.get(chat.id), errorMessage(e));
      }
      if (runs.peek(chat.id)) shell.dispatch(chat.id, { type: "prepared", next: "send_next" });
    })();
    return store.chats.get(chat.id) ?? chat;
  };

  /** 送信前の引き継ぎ失敗をやり直す。すでに記録した指示は同じ発言として再開する。 */
  const retryProviderHandoff = async (chatId: number): Promise<{ warning: string | null }> => {
    shell.requireChat(chatId);
    shell.requireIdle(chatId, "AI の引き継ぎの再試行");
    const hold = shell.trustHoldOf(chatId);
    if (hold) throw new Conflict(hold.message);
    const { providerSwitch: port } = deps;
    const pending = deps.providerHandoff?.pending(chatId);
    if (!pending || pending.state !== "blocked") throw new Conflict("再試行できる AI の引き継ぎがありません");
    if (!port) throw new Conflict("添付の保存先がないため、引き継ぎを再試行できません");
    // 再試行できたら送信待ちの次を送る（記録した指示を送り直したら、その作業が段階を引き継ぐ）
    return withIdleChat(
      shell,
      chatId,
      "handoff_retry",
      "AI の引き継ぎの再試行",
      async ({ still }) => {
        let claimed = false;
        try {
          const attempt = store.events.list(chatId, { after: pending.eventId, types: ["user"], limit: 1 })[0];
          const prepared = attempt?.type === "user" ? await followupPrompt(deps, chatId, attempt.data.text, attempt.data.attachments ?? [], attempt.data.resume_workflows) : null;
          const result = await port.retry(chatId, attempt?.type === "user", still);
          claimed = attempt?.type === "user";
          if (attempt?.type === "user" && prepared !== null) {
            store.chats.update(chatId, { status: "running", error: null, unread: false });
            void shell.execute(chatId, { chatId, prompt: prepared.prompt, promptId: attempt.data.message_uuid, ...imagesOf(prepared.images), claimedHandoffEventId: pending.eventId }, "message", null);
          }
          return result;
        } catch (error) {
          // 再準備後の失敗でも、元の指示を飛ばして次の待ちを送らない。
          deps.providerHandoff?.failed(chatId, pending.eventId, errorMessage(error), claimed);
          throw error;
        }
      },
      { check: false, conflict: "チャットの状態が変わったため、再試行できません", next: (ok) => (ok ? "send_next" : undefined) },
    );
  };

  const startNow = async (input: StartChatInput): Promise<Chat> => {
    const project = store.projects.get(input.projectId);
    const provider = input.provider ?? project?.provider;
    if (project && provider && shell.trustOf({ project_id: project.id, worktree_path: input.worktreePath || null, provider }).hold) return startQueued(input);
    // 終えるのを待つ間に頼まれた（スマホなど）: 開き直したら送る。そのまま終われば、次の起動で聞く
    if (shell.quitPause.active()) return startQueued(input);
    if (shell.noteWaitOf({ project_id: input.projectId, note_path: input.notePath ?? null }) !== null) return startQueued(input);
    let made: number | null = null;
    const begin = (chatId: number) => {
      made = chatId;
      shell.dispatch(chatId, { type: "begin", why: input.prepareSession ? "inherit" : "send" });
    };
    const { chat, prompt, messageUuid, images } = await createChat(deps, input, begin).catch((e: unknown) => {
      if (made !== null) shell.dispatch(made, { type: "prepared" });
      throw e;
    });
    const item = { chatId: chat.id, prompt, promptId: messageUuid, ...imagesOf(images) };
    // 作ったチャットはもう一覧に出ているので、上の機能の準備が失敗しても止めずに動かす（何ができなかったかは会話に残す）
    try {
      input.beforeRun?.(chat, { queued: false });
    } catch (e) {
      recordEvent(store, runs.get(chat.id), { type: "notice", message: `始める前の準備ができませんでした（${errorMessage(e)}）。そのまま始めます` });
    }
    if (input.prepareSession) inheritThenExecute(chat.id, input.prepareSession, item);
    else void shell.execute(chat.id, item, "message", null);
    return store.chats.get(chat.id)!;
  };

  return {
    retryProviderHandoff,

    /**
     * 作業場所を用意してから始める新しいチャット: 用意を待たずにチャットを作って返し、最初の依頼は、移り終わってから送る予約に置く（用意に失敗しても、本体では始めない）。
     * planned は、作る前に確かめた移す先。予約できなければ（同じ名前の予約が、作る間に入った）、作ったチャットを残さずに断る
     */
    async startReserved(input: StartChatInput, planned: PlannedMove, fromDraft: MoveReservation["from_draft"]): Promise<Chat> {
      const chat = await createQueuedChat(deps, input);
      try {
        const gate = input.beforeReserved ? input.beforeReserved(chat) : input.gate;
        if (!input.beforeReserved) prepareWaiting(input, chat);
        shell.reservations.addReserved(chat.id, planned, { text: input.prompt, attachments: input.attachments, gate }, { from_draft: fromDraft });
      } catch (e) {
        deps.chatRemover?.removeByUser("delete", chat);
        throw e;
      }
      return store.chats.get(chat.id) ?? chat;
    },

    /**
     * 新しいチャットを作ってすぐ動かす（親の会話を写すなら、写し終えてから）。作った直後から作業中に数える（最初の発言の下ごしらえの間に送られても、実行を 2 つ並べない）。
     * プロジェクトの信頼で始められなければ、最初の依頼を送信待ちに置く（AI が作ったチャット・信頼を決める前に作ったチャット）
     */
    start(input: StartChatInput): Promise<Chat> {
      // 行を書いたすぐあとに作業を始めるので、始め終えるまで「使い始めている」と登録しておく（片付けが、始まりかけの作業のフォルダを消さないように）
      return shell.holds.whileEntering(input.worktreePath, () => startNow(input));
    },

    /** 切り替えを排他的に準備する。確認中に送信待ちが変わった場合は古い内容で確定しない。 */
    async switchProvider(chatId: number, expectedProvider: ProviderId, target: ProviderId, requireConfirmation?: () => void): Promise<{ chat: Chat; warning: string | null }> {
      const chat = shell.requireChat(chatId);
      shell.requireIdle(chatId, "AI の切り替え");
      if (chat.provider !== expectedProvider || chat.provider === target || !providerCan(target, "switch") || !providerCan(chat.provider, "switch")) throw new Conflict("チャットの状態が変わったため、AI を切り替えられません");
      const blocked = deps.providerHandoff?.blocksSwitch(chatId, chat.provider) ?? null;
      if (blocked) throw new Conflict(blocked);
      const { providerSwitch: port } = deps;
      if (!port) throw new Conflict("添付の保存先がないため、AI を切り替えられません");
      const run = runs.get(chatId);
      const queueWasPaused = queuePaused(run.run);
      const queuedIds = run.outbox.later.map((message) => message.id);
      return withIdleChat(
        shell,
        chatId,
        "switch_provider",
        "AI の切り替え",
        async ({ still }) => {
          const provider = deps.providers[target];
          const status = await provider.status();
          const auth = await deps.providerKeys?.authFor(target);
          if (!provider.implemented || !status.implemented || !status.installed) throw new Conflict("切り替え先の AI が利用できません");
          if (auth?.mode === "api_key" ? !auth.apiKey : !status.logged_in) throw new Conflict("切り替え先の AI にログインまたは API キーの設定が必要です");
          const requireStable = () => {
            still();
            requireConfirmation?.();
          };
          return port.commit({ chatId, expectedProvider, target, queueWasPaused, queuedIds }, requireStable);
        },
        { check: false, watchQueue: true, conflict: "送信待ちやチャットの状態が変わったため、AI を切り替えられません", next: (ok) => (ok ? "send_next" : undefined) },
      );
    },

    /** 受信不明時に利用者が重複の可能性を承知して再送を選んだ場合だけ実行する。 */
    async confirmResendProviderHandoff(chatId: number, eventId: number): Promise<{ warning: string | null }> {
      shell.requireChat(chatId);
      shell.requireIdle(chatId, "AI の引き継ぎの再送");
      if (!deps.providerHandoff?.confirmResend(chatId, eventId)) throw new Conflict("AI の引き継ぎ状態が変わりました。確認し直してください");
      return retryProviderHandoff(chatId);
    },

    /**
     * AI が予約した作業場所の移動を利用者が取り消す（画面・スマホの取り消し。会話にお知らせを残す。予約がなければ 409）。
     * 取り消したことは AI にも伝える: 作業中で足せるなら、いまの作業にその場で足す（次の切れ目で読む）。足せない（作業していない・圧縮の間・入力を閉じた）なら、
     * 知らせのためだけに動かさず、次に送るもの（新しい実行の文脈か、次に伝える発言の頭）に一度だけ添える
     */
    cancelWorkplaceMove(chatId: number) {
      const task = turnEnds.cancel(chatId, "move_workplace");
      if (!task) throw new Conflict("取り消す予約はありません（もう移したか、取り消しました）");
      const run = runs.get(chatId);
      recordEvent(store, run, { type: "notice", message: `AI が予約した「${task.label}へ移る」を取り消しました` });
      const note = task.cancelled?.();
      if (!note) return;
      const told = run.busy && holdOf(run.run) === null && Boolean(run.handle?.control?.tell(note, randomUUID()));
      if (!told) run.pendingNote = note;
    },

    /** 裏で動いている作業を 1 つ止める（サブエージェント・コマンド。作業中でなければ 409） */
    async stopBackgroundTask(chatId: number, taskId: string): Promise<void> {
      const control = runs.get(chatId).handle?.control;
      if (!control) throw new Conflict("このチャットは作業中ではありません");
      await control.stopTask(taskId);
    },
  };
}
