// 殻の命令のうち、文を組み立ててから行うもの: 作業を動かす（start_turn）・いまの作業に「いま」を足す（tell）
import { randomUUID } from "node:crypto";
import { takePendingNote } from "./turn/execute";
import { followupPrompt, isLocalCommand, nameOnFirstMessage } from "@/features/chat/core/input";
import type { QueueGateCheck } from "@/features/chat/core/ports";
import type { Effect } from "@/features/chat/core/run/machine/types";
import { recordEvent, recordSent } from "./record";
import { Conflict } from "@/foundation/core/errors";
import { errorMessage } from "@shared/foundation/errors";
import { manualPreCompactMessage, postCompactMessage } from "@shared/chat/prompts";
import { NO_CONTEXT_LIMITS } from "@shared/chat/contextLimits";
import { marksOf } from "@shared/chat/handoff";
import { pickRunOptions } from "@shared/ai/chatOptions";
import { isMoveRow } from "@shared/chat/reservation";
import type { ChatRun } from "./chatRun";
import type { RunShell } from "./shell";
import type { TurnImage } from "@/features/ai/core/index";
import type { TurnRequest } from "./turn/contributor";

/**
 * 作業を動かす（指示なら文を組み立てて発言を記録してから。組み立てられなければ送信待ちの次へ進み、送った所に理由を返す・残す）。
 * 印のある行は送る直前に照らし合わせ、合わなければ送らない（送信待ちから出した行は外して知らせを残し、次を送る。先頭に戻すと後ろまで止まるため）
 */
export async function startTurn(shell: RunShell, chatId: number, run: ChatRun, effect: Extract<Effect, { do: "start_turn" }>): Promise<void> {
  const { store } = shell.deps;
  if (effect.turn === "compact" || effect.turn === "pre_compact") {
    store.chats.update(chatId, { status: "running", error: null });
    if (effect.turn === "compact") return void shell.execute(chatId, { chatId, prompt: "/compact", compact: true, ...(effect.trigger ? { compactTrigger: effect.trigger } : {}) }, "compact", effect.trigger ?? "manual", effect.chain);
    // この指示の作業の途中で自動の圧縮が来ても、もう足さない（記録から導く preCompactSent）。圧縮が終わるまで「いま」は預かる
    const messageUuid = randomUUID();
    recordEvent(store, run, { type: "user", text: effect.text!, pre_compact: true, message_uuid: messageUuid });
    return void shell.execute(chatId, { chatId, prompt: manualPreCompactMessage(effect.text!), promptId: messageUuid }, "pre_compact", "manual");
  }
  const m = effect.item!;
  const post = effect.turn === "post_compact";
  const gate = m.gate ? shell.queueGateOf(m.gate.kind) : undefined;
  const move = isMoveRow(m) ? m.move : null;
  const stopRequested = () => run.run.phase.kind === "preparing" && run.run.phase.stopRequested;
  /** 移り終えた予約の頼む文は、送れなくても捨てない（人が［送る］［送らずに外す］を選ぶ） */
  const keep = (error: string | null) => void shell.dispatch(chatId, { type: "reserved_unsent", error });
  if (move && store.chats.get(chatId)?.worktree_path !== move.to.path) {
    // 移ったあとにワークツリーを片付けて、本体へ戻ったなど。ここで送ると、頼んだ所と違う場所で動く
    shell.dispatch(chatId, { type: "reserved_misplaced", error: `移した先（${move.to.label}）からチャットが移っているので、送りませんでした`, fix: "target", before: shell.reservations.statusOf(chatId) });
    return;
  }
  if (gate) {
    const chat = store.chats.get(chatId);
    if (!chat) {
      shell.dispatch(chatId, { type: "sending_done" });
      shell.dispatch(chatId, { type: "prepared" });
      return;
    }
    let verdict: QueueGateCheck;
    try {
      verdict = await gate.check(chat, m, { when: "send", worktree_path: chat.worktree_path });
    } catch (e) {
      const reason = errorMessage(e);
      verdict = { ok: false, reason, notice: `${m.gate!.label}を、送信待ちから外しました（${reason}）` };
    }
    if (!store.chats.get(chatId)) {
      shell.dispatch(chatId, { type: "sending_done" });
      shell.dispatch(chatId, { type: "prepared" });
      return;
    }
    if (stopRequested()) {
      if (move) return keep(null);
      shell.dispatch(chatId, { type: "queue_restore_head", item: m });
      return;
    }
    if (!verdict.ok) {
      if (!move) return verdict.hold && !effect.fresh ? holdGated(shell, chatId, run, effect, verdict) : dropGated(shell, chatId, run, effect, verdict);
      // いまは送れないだけの予約も、頼む文を残して人が送り直せるようにする
      return verdict.keep || verdict.hold ? keep(verdict.reason) : void shell.dispatch(chatId, { type: "reserved_dropped", notice: verdict.notice });
    }
  }
  let prepared: Awaited<ReturnType<typeof followupPrompt>>;
  try {
    prepared = await followupPrompt(shell.deps, chatId, post ? postCompactMessage(m.text) : m.text, m.attachments, m.resume_workflows);
  } catch (e) {
    if (move) return keep(errorMessage(e));
    shell.dispatch(chatId, { type: "sending_done" });
    // 送れなかった間に届いた指示（待ちの列）は取り残さない
    shell.dispatch(chatId, { type: "prepared", next: "send_next" });
    if (effect.from !== "user") store.events.add(chatId, { type: "error", message: `${effect.from === "queue" ? "待ちの指示を送れませんでした" : "圧縮のあとに指示を送れませんでした"}: ${errorMessage(e)}` });
    throw e;
  }
  // アプリを終えるところ: 出す箱から出した行は保存した箱に残っているので、始めずに置いておく（起動したときに送信待ちとして聞く）
  if (shell.shuttingDown && run.run.sending) return;
  // 終えるのを待つ間に入った: 行を戻す（開き直したら聞く）
  if (shell.quitPause.holds(chatId) && run.run.sending) {
    if (move) return keep(null);
    shell.dispatch(chatId, { type: "queue_restore_head", item: m });
    return;
  }
  if (move && stopRequested()) return keep(null);
  if (gate?.onStart) {
    try {
      const currentChat = store.chats.get(chatId);
      if (!currentChat) throw new Conflict("チャットが見つかりません");
      await gate.onStart(currentChat, m);
    } catch (e) {
      const reason = errorMessage(e);
      if (move) return keep(reason);
      return dropGated(shell, chatId, run, effect, { ok: false, reason, notice: `${m.gate!.label}を、送信待ちから外しました（${reason}）` });
    }
  }
  // 自分で送った: つながったら再開する・再開するかを聞くのをやめる（自動の再開から送ったときは続ける）。起動したときの再開の確かめで、作業を続けるかも聞かない
  shell.dispatch(chatId, { type: "forget_recovery" });
  shell.dispatch(chatId, { type: "forget_interrupted" });
  const messageUuid = randomUUID();
  // 聞かずに開いた子チャット（名前も発言もない）は、最初に送った文から名前を付ける
  if (!post) nameOnFirstMessage(shell.deps, chatId, m.text, m.attachments);
  recordSent(store, run, { type: "user", text: m.text, ...(m.attachments.length ? { attachments: m.attachments } : {}), ...prepared.handover, ...(post ? { post_compact: true } : {}), ...marksOf({ ...m, ...prepared.resumed }), message_uuid: messageUuid }, run.outbox);
  // 発言の記録を配ってから、送信中を外す（画面で送った指示が消えて見える間を作らない）
  shell.dispatch(chatId, { type: "sending_done" });
  // チャット欄でモデルや権限モードを変えた場合は、この続きから反映する
  const options = pickRunOptions(m.options);
  // モデルが変わったら、前のモデルのコンテキストの上限は当てにならない（この作業で読み直す）。書いていない（undefined）は「変えない」、null は「AI の既定のモデル」
  const modelChanged = options.model !== undefined && options.model !== store.chats.get(chatId)?.model;
  store.chats.update(chatId, { status: "running", error: null, unread: false, ...options, ...(modelChanged ? NO_CONTEXT_LIMITS : {}) });
  void shell.execute(chatId, { chatId, prompt: prepared.prompt, promptId: messageUuid, ...imagesOf(prepared.images) }, effect.turn, null, effect.chain);
}

/**
 * 照らし合わせで止めた印のある行を送らない。新しく送った指示は残さずに 409 で断る。送信待ちから出した行は戻さずに外し、
 * チャットに知らせを残して次を送る（［すぐ送る］で出した行なら、押した所にも知らせの文で 409 を返す）
 */
function dropGated(shell: RunShell, chatId: number, run: ChatRun, effect: Extract<Effect, { do: "start_turn" }>, verdict: Extract<QueueGateCheck, { ok: false }>): void {
  shell.dispatch(chatId, { type: "sending_done" });
  if (effect.fresh) {
    shell.dispatch(chatId, { type: "prepared" });
    throw new Conflict(verdict.reason);
  }
  recordEvent(shell.deps.store, run, { type: "notice", message: verdict.notice });
  shell.dispatch(chatId, { type: "prepared", next: "send_next" });
  if (effect.from === "user") throw new Conflict(verdict.notice);
}

/** いまは送れないだけの印のある行を、送信待ちの先頭に戻し、送信待ちを止めて知らせる（送れるようになったら、利用者が再開する） */
function holdGated(shell: RunShell, chatId: number, run: ChatRun, effect: Extract<Effect, { do: "start_turn" }>, verdict: Extract<QueueGateCheck, { ok: false }>): void {
  // 戻してから止める（逆だと、戻すまでの間は送信待ちが空で、止めた印が残らないことがある）
  shell.dispatch(chatId, { type: "queue_restore_head", item: effect.item! });
  shell.dispatch(chatId, { type: "set_paused", paused: true });
  recordEvent(shell.deps.store, run, { type: "notice", message: verdict.notice });
  if (effect.from === "user") throw new Conflict(verdict.notice);
}

/** 添えた画像があるときだけ依頼に載せる */
export const imagesOf = (images: TurnImage[]): Pick<TurnRequest, "images"> => (images.length > 0 ? { images } : {});

/**
 * いまの作業に「いま」を足す（文を組み立ててから。組み立てている間に作業が終わった・足せなくなった・次の命令が出たら足さない = 行は預かりに残る）。
 * まだ AI に伝えていない Kickoff からの知らせ（作業場所を移す予約の取り消しなど）があれば、頭に一度だけ添える
 */
export async function tellItem(shell: RunShell, chatId: number, run: ChatRun, { turnId, item }: Extract<Effect, { do: "tell" }>) {
  const { store } = shell.deps;
  const chat = store.chats.get(chatId);
  // モデルへの追加指示に混ぜるとコマンドが動かず、保留中の文脈も受け取れないため、次の実行まで預かる。
  if (chat && !item.post_compact && isLocalCommand(shell.deps, chat, item.text, item.attachments)) {
    shell.dispatch(chatId, { type: "tell_result", id: item.id, ok: false });
    return;
  }
  const seq = ++run.tellSeq;
  const post = item.post_compact === true;
  const stale = () => {
    const { phase } = run.run;
    return seq !== run.tellSeq || phase.kind !== "turn" || phase.id !== turnId || phase.telling !== item.id;
  };
  let prepared: Awaited<ReturnType<typeof followupPrompt>>;
  try {
    prepared = await followupPrompt(shell.deps, chatId, post ? postCompactMessage(item.text) : item.text, item.attachments, item.resume_workflows);
  } catch (e) {
    if (stale()) return;
    store.events.add(chatId, { type: "error", message: `圧縮のあとに指示を伝えられませんでした: ${errorMessage(e)}` });
    return void shell.dispatch(chatId, { type: "tell_result", id: item.id, ok: false, drop: true });
  }
  if (stale()) return;
  const messageUuid = randomUUID();
  const note = post ? null : run.pendingNote;
  const prompt = note ? `${note}\n\n${prepared.prompt}` : prepared.prompt;
  const ok = Boolean(run.handle?.control?.tell(prompt, messageUuid));
  if (ok) {
    run.told.push(prompt);
    if (note && run.pendingNote === note) takePendingNote(run);
    // 自分で送った: つながったら再開する・再開するかを聞くのをやめる（起動したときの再開の確かめで、作業を続けるかも聞かない）
    if (!post) {
      shell.dispatch(chatId, { type: "forget_recovery" });
      shell.dispatch(chatId, { type: "forget_interrupted" });
    }
    recordSent(store, run, { type: "user", text: item.text, ...(item.attachments.length ? { attachments: item.attachments } : {}), ...prepared.handover, ...(post ? { post_compact: true } : {}), ...marksOf({ ...item, ...prepared.resumed }), message_uuid: messageUuid }, { ...run.outbox, now: run.outbox.now.filter((m) => m.id !== item.id) });
    if (!post && store.chats.get(chatId)?.unread) store.chats.setUnread(chatId, false);
    shell.markTold(chatId, item.id);
  }
  shell.dispatch(chatId, { type: "tell_result", id: item.id, ok });
}
