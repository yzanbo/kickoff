// 送信待ち先頭の送信直前ゲート（ChatQueueGate）を非同期で再照合し、条件回復時は保留を解除して送信待ちを再始動する
import type { RunShell } from "./shell";

/** チャット単位の再照合コントローラ（非同期照合の前後で先頭行や作業状態が変わった古い結果を破棄する） */
export class QueueGateRechecker {
  private readonly generations = new Map<number, number>();
  /** busy 中に条件変更の通知を受けたチャット（idle に戻った直後に再照合する） */
  private readonly deferred = new Set<number>();

  constructor(private readonly shell: RunShell) {}

  /** idle に戻ったチャットに保留中の再照合要求があれば実行する */
  onIdle(chatId: number): void {
    if (!this.deferred.delete(chatId)) return;
    void this.recheck({ chatId });
  }

  /** チャット削除時に保持状態を破棄する */
  forget(chatId: number): void {
    this.deferred.delete(chatId);
    this.generations.delete(chatId);
  }

  /** 条件に合う待機中チャットの先頭ゲートを再照合する（filter を省けば全チャット） */
  async recheck(filter?: { projectId?: number; chatId?: number }): Promise<void> {
    const targets: {
      chat: NonNullable<ReturnType<RunShell["deps"]["store"]["chats"]["get"]>>;
      head: NonNullable<ReturnType<RunShell["runs"]["all"]>[number]["outbox"]["later"][number]>;
      hold: NonNullable<ReturnType<RunShell["runs"]["all"]>[number]["run"]["gates"]["gateHold"]>;
      gate: NonNullable<ReturnType<RunShell["queueGateOf"]>>;
    }[] = [];
    for (const run of this.shell.runs.all()) {
      if (filter?.chatId !== undefined && run.chatId !== filter.chatId) continue;
      const chat = this.shell.deps.store.chats.get(run.chatId);
      if (!chat) continue;
      if (filter?.projectId !== undefined && chat.project_id !== filter.projectId) continue;
      const head = run.outbox.later[0];
      const hold = run.run.gates.gateHold;
      const hasGateHold = Boolean(head?.gate && hold && hold.item_id === head.id);
      const sendingGate = run.sending.some((m) => Boolean(m.gate));
      if (run.busy) {
        // 作業場所移動などの withIdleChat（preparing）や実行中に変更通知が来た場合、idle 復帰直後に再照合する
        if (hasGateHold || sendingGate) this.deferred.add(chat.id);
        continue;
      }
      if (!hasGateHold || !head?.gate || !hold) continue;
      this.deferred.delete(chat.id);
      const gate = this.shell.queueGateOf(head.gate.kind);
      if (gate) targets.push({ chat, head, hold, gate });
    }
    await Promise.all(targets.map(({ chat, head, hold, gate }) => this.recheckOne(chat.id, chat, head, hold, gate)));
  }

  private async recheckOne(
    chatId: number,
    chat: NonNullable<ReturnType<RunShell["deps"]["store"]["chats"]["get"]>>,
    head: RunShell["runs"] extends never ? never : NonNullable<ReturnType<RunShell["runs"]["all"]>[number]["outbox"]["later"][number]>,
    hold: NonNullable<ReturnType<RunShell["runs"]["all"]>[number]["run"]["gates"]["gateHold"]>,
    gate: NonNullable<ReturnType<RunShell["queueGateOf"]>>,
  ): Promise<void> {
    const seq = (this.generations.get(chatId) ?? 0) + 1;
    this.generations.set(chatId, seq);
    let verdict: Awaited<ReturnType<typeof gate.check>>;
    try {
      verdict = await gate.check(chat, head);
    } catch {
      return;
    }
    if (this.generations.get(chatId) !== seq) return;
    const current = this.shell.runs.peek(chatId);
    if (!current || current.busy) return;
    const nowHead = current.outbox.later[0];
    if (!nowHead || nowHead.id !== head.id) return;
    if (current.run.gates.gateHold?.item_id !== head.id) return;
    if (verdict.ok) {
      this.shell.dispatch(chatId, { type: "gates", patch: { gateHold: null } });
      this.shell.dispatch(chatId, { type: "send_next" });
      return;
    }
    if (hold.reason !== verdict.reason) {
      this.shell.dispatch(chatId, {
        type: "gates",
        patch: { gateHold: { item_id: head.id, kind: hold.kind, reason: verdict.reason } },
      });
    }
  }
}
