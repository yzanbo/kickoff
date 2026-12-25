import type { RunShell } from "./shell";
import { publicQueueOf, queueStateOf } from "@/features/chat/core/live";
import { stoppedWorkflows } from "@/features/chat/core/workflowResume";
import type { QueueCommand } from "@shared/chat/queueCommand";
import type { Chat, QueueGateMeta, WorkChain } from "@shared/chat/types";
import type { QueueState } from "@shared/chat/chatLive";
import type { QueueSendBody, SendBody, SendResult } from "@shared/chat/send";
import { marksOf } from "@shared/chat/handoff";
import type { Lane, RunEvent } from "@/features/chat/core/run/machine/types";

/**
 * 送る・伝える・送信待ち（チャットごとの出す箱の later）と預かり（now）の受け手。どの操作も出来事にして殻の dispatch に渡すだけ
 * （決まりは machine の step。列の出し入れは @shared/chat/outbox・queueCommand の純粋な関数）。
 * できなければ失敗の種類の例外を投げる（列にない指示は 404・送るものがないなどの状態は 409・入力は 400。@/foundation/core/errors）
 */
export interface InternalSendOptions {
  gate?: QueueGateMeta;
  queueBehindExisting?: boolean;
  /** 止まった作業を続ける指示（自動の再開）が引き継ぐ一続きの作業 */
  chain?: WorkChain;
  /** 作業場所の片付け中でも断らずに送信待ちに留め、片付けが終わったら送る（Kickoff が中から送るもの。断ると消える） */
  keepWhenHeld?: boolean;
  /** 人が送った指示（ノートの準備を待つ間は送信待ちに留める）。外から付け外しできると待つ決まりを外せるので、HTTP の本文では受けない */
  fromUser?: true;
}

export function queueWindow(shell: RunShell) {
  const boxOf = (chatId: number) => shell.runs.get(chatId).outbox;
  /** 送る関数 1 本（when: now = 止めずに伝える / later = 作業中なら送信待ちへ / 省けば作業中は 409。決まりは step の send）。送った結果と、そのあとのチャット・送信待ち */
  const message = async (chatId: number, body: SendBody, internal: InternalSendOptions = {}): Promise<SendResult & { id: string | null }> => {
    shell.requireChat(chatId);
    const sent = {
      text: body.text ?? "",
      options: body.options ?? {},
      attachments: body.attachments ?? [],
      // 「止まった作業のものをまとめて」は、いま選ぶ（送信待ちで待つ間に別の作業が終わると、止まった作業が分からなくなる）
      marks: marksOf({ ...body, resume_workflows: body.resume_workflows === "stopped" ? stoppedWorkflows(shell.deps.store, chatId).map((run) => run.task_id) : body.resume_workflows }),
      ...(internal.gate ? { gate: internal.gate } : {}),
      ...(internal.chain ? { chain: internal.chain } : {}),
    };
    const done = shell.run(chatId, {
      type: "send",
      when: body.when ?? "idle",
      message: sent,
      hold: body.hold ?? false,
      ...(internal.queueBehindExisting ? { queueBehindExisting: true } : {}),
      ...(internal.keepWhenHeld ? { keepWhenHeld: true } : {}),
      ...(internal.fromUser ? { fromUser: true } : {}),
    });
    const reply = done.effects.find((e) => e.do === "reply");
    const result = await shell.answer(chatId, done);
    return { result, chat: shell.requireChat(chatId), queue: publicQueueOf(shell.runs.get(chatId)), id: reply?.result === "queued" ? reply.id : null };
  };
  return {
    message,

    /** 送信待ちを変える命令の列（全部通るか、1 つも変えない。並び・線が変わって次を送ったら、送る準備が済むまで待つ）。そのあとの送信待ち */
    async queue(chatId: number, commands: QueueCommand[]): Promise<QueueState> {
      shell.requireChat(chatId);
      await shell.answer(chatId, shell.run(chatId, { type: "queue", commands }));
      return publicQueueOf(shell.runs.get(chatId));
    },

    /** 送信待ちをすぐ送る（now = その 1 件・all = まとめて 1 件に・in_order = 1 件ずつ順に）。そのあとの送信待ち */
    async queueSend(chatId: number, body: QueueSendBody): Promise<QueueState> {
      shell.requireChat(chatId);
      const event: RunEvent = body.mode === "now" ? { type: "queue_send", mode: "now", id: body.ids[0] } : body.mode === "all" ? { type: "queue_send", mode: "all", ...(body.ids ? { ids: body.ids } : {}) } : { type: "queue_send", mode: "in_order" };
      await shell.answer(chatId, shell.run(chatId, event));
      return publicQueueOf(shell.runs.get(chatId));
    },

    /** 画面で書き直している行を丸ごと置き換える（空なら外す。開いている間、画面は持ち時間 EDIT_HOLD_TTL_MS より短い間隔で知らせ直す）。そのあとの送信待ち */
    editing(chatId: number, lane: Lane, ids: string[]): QueueState {
      shell.dispatch(chatId, { type: "editing", lane, ids });
      return publicQueueOf(shell.runs.get(chatId));
    },

    /** 送信待ちの様子（コアの中で読む形。画面へは publicQueueOf を通す） */
    queueState: (chatId: number) => queueStateOf(shell.runs.get(chatId)),

    /** 送信待ちの様子（画面へ出す形） */
    publicQueue: (chatId: number) => publicQueueOf(shell.runs.get(chatId)),

    /** 送信待ちのうち、渡した行だけを消す（もうない行は飛ばす） */
    removeQueued(chatId: number, ids: readonly string[]): void {
      const left = boxOf(chatId).later.filter((m) => ids.includes(m.id)).map((m) => m.id);
      if (left.length > 0) shell.run(chatId, { type: "queue", commands: [{ op: "remove", ids: left }] });
    },

    /**
     * 会話を要約して、コンテキストを空ける（Claude Code の /compact を手で実行する）。会話の記録には発言として残さず、要約したこと（compact イベント）だけが残る。
     * 作業中なら、圧縮前指示をいまの作業に足すか、予約する（送信待ちのいちばん上に圧縮の行）。圧縮前指示があれば、先にその指示を送り、その作業が最後まで終わってから圧縮する
     */
    async compact(chatId: number): Promise<Chat> {
      shell.requireChat(chatId);
      await Promise.all(shell.run(chatId, { type: "compact" }).started);
      return shell.requireChat(chatId);
    },

    /** 手でコンテキストを消去する: 作業していなければその場で消去し、送信待ちがあれば次を送る。作業中なら、いまのやり取りが終わったらすぐ消去する予約 */
    clear(chatId: number): Chat {
      shell.requireChat(chatId);
      shell.run(chatId, { type: "clear", pump: true });
      return shell.requireChat(chatId);
    },

    /** つながったら自動で再開するのをやめる（待っていなければ 409） */
    stopReconnect(chatId: number): void {
      shell.run(chatId, { type: "stop_reconnect" });
    },
  };
}
