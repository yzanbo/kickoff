// プロジェクトの信頼の答えを待つ回答待ち（チャットごとに 1 つ）。答えは入力欄の上の信頼の確かめで受けるので、ここは回答待ちに見せるだけで、何も決めない
import type { ApprovalCenter } from "@/features/chat/core/approvals";
import type { ChatStoreDeps } from "@/features/chat/core/stores";

/** 回答待ちの見出し（説明は始めさせない理由の文） */
const TRUST_ASK_TITLE = "プロジェクトの信頼の答えを待っています";

/**
 * 信頼の答えを待つ回答待ち。承認のカードと同じ一覧に置くので、状態・数・通知・スマホは回答待ちとして数える（カードは描かず、信頼の確かめで答える）。
 * 取り下げるのは、答えて始められるようになった・待たない理由に変わった・送信待ちが空になった・作業が始まった・チャットを消したとき（殻が呼ぶ）
 */
export class TrustAsks {
  private readonly asking = new Map<number, AbortController>();

  constructor(private readonly deps: { store: Pick<ChatStoreDeps, "chats">; approvals: ApprovalCenter }) {}

  /** 聞く（このチャットで聞いていれば聞き直さない。カードの答えでは信頼を決めないので、答えられたら外すだけ） */
  ask(chatId: number, message: string) {
    if (this.asking.has(chatId)) return;
    const chat = this.deps.store.chats.get(chatId);
    if (!chat) return;
    const controller = new AbortController();
    this.asking.set(chatId, controller);
    const { decision } = this.deps.approvals.request({ chatId, projectId: chat.project_id }, { kind: "trust", toolName: "trust", input: {}, title: TRUST_ASK_TITLE, description: message, canRemember: false }, controller.signal);
    void decision.then(() => {
      if (this.asking.get(chatId) === controller) this.asking.delete(chatId);
    });
  }

  /** 取り下げる（聞いていなければ何もしない） */
  withdraw(chatId: number) {
    const controller = this.asking.get(chatId);
    if (!controller) return;
    this.asking.delete(chatId);
    controller.abort();
  }

  has(chatId: number): boolean {
    return this.asking.has(chatId);
  }
}
