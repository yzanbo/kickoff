// チャットの AI がチャットをアーカイブする・消す（kickoff_chat の archive_chat・delete_chat の中身。プロバイダーに依らない）。
// 使うのは利用者が頼んだときだけ（ツールの説明で伝える）。どちらも戻せる（アーカイブは画面から戻せ、削除は Kickoff のゴミ箱に 3 日）ので承認は聞かない。
// 相手は同じプロジェクトのチャット（家系に依らない）で、子孫も一緒（画面のアーカイブ・削除と同じ）。作業中のチャットが含まれていれば断る。
// ただし、作業中なのがツールを呼んだチャット自身だけ（自分・自分の祖先を頼まれた）なら、その作業が終わってから行う（作業の終わりの予約 reserveAtTurnEnd。送信待ちは止めておく）
import type { TurnEndTask } from "@/features/chat/core/turnEnd";
import { errorMessage } from "@shared/foundation/errors";
import { CHAT_CLEANUP_ACTION_LABELS, type ChatRemoveAction } from "@shared/chat/chatCleanup";
import { ARCHIVED_EXPIRY_NOTE } from "@shared/chat/expiry";
import { pinnedIncludedNote, pinnedInFamilies } from "@shared/chat/family";
import { chatName, type Chat } from "@shared/chat/types";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { WORKPLACE_HELD_NOTE, type Occupied } from "@shared/foundation/workplaceHold";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import type { TrashApi } from "@/features/trash/core/index";
import { toolChat } from "./context";
import { descendantsOf } from "@/features/chat/core/family";
import { archiveChatFamily } from "@/features/chat/core/update";
import { trashChat } from "@/features/chat/core/sessions/chatTrash";
import type { WorkplaceHold } from "@/features/chat/core/holdMark";

export interface ChatRemoverDeps {
  store: Pick<ChatStoreDeps, "chats" | "events" | "agentSessions" | "logRevisions" | "db" | "settings" | "projects" | "groups" | "trash" | "snippets">;
  /** チャットの実行の殻（作業中か・作業中の状態を捨てる・作業の終わりの予約） */
  runner: { isBusy(chatId: number): boolean; occupiedBy(chatId: number): Occupied | null; reservationOf(chatId: number): object | null; requireNoWork(chatId: number, action: string, own?: WorkplaceHold): void; forget(chatId: number): void; reserveAtTurnEnd(chatId: number, task: TurnEndTask): void };
  trashBin: Pick<TrashApi, "addRecord">;
}

/** 一緒に扱う子孫の数の添え書き */
const withOthers = (count: number) => (count > 0 ? `（子チャットなど ${count} 件も一緒に）` : "");

export class ChatRemover {
  constructor(private readonly deps: ChatRemoverDeps) {}

  /**
   * AI の archive_chat・delete_chat。chatId のチャットの AI が targetId のチャットをアーカイブする・消す。
   * AI に返す文を返す（できなければ理由の文で throw）
   */
  fromChat(chatId: number, action: ChatRemoveAction, targetId: number): string {
    const { store, runner } = this.deps;
    const { self: selfChat, chatInProject } = toolChat(store.chats, chatId);
    const self = selfChat();
    const target = chatInProject(self, targetId, "list_project_chats・list_family_chats で ID を確かめてください");
    const label = `チャット「${chatName(target, "ui")}」（ID ${target.id}）`;
    if (action === "archive" && target.archived_at !== null) return `${label}は、もうアーカイブしてあります。`;
    const family = this.familyOf(action, target);
    const busy = family.filter((c) => c.id !== chatId && runner.isBusy(c.id));
    if (busy.length > 0) {
      throw new Error(
        `作業中のチャット（${busy.map((c) => `「${chatName(c, "ui")}」`).join("・")}）が含まれているので${CHAT_CLEANUP_ACTION_LABELS[action]}できません（待たずに断りました）。作業が終わってから、もう一度頼んでください`,
      );
    }
    // 利用者が選んだ移動を、AI の片付けで黙って取りやめない
    const reserved = family.filter((c) => runner.reservationOf(c.id) !== null);
    if (reserved.length > 0) {
      throw new Error(`作業場所を移す予約をしたチャット（${reserved.map((c) => `「${chatName(c, "ui")}」`).join("・")}）が含まれているので${CHAT_CLEANUP_ACTION_LABELS[action]}できません。利用者が予約をやめるか、移り終えてから、もう一度頼んでください`);
    }
    // 片付け中なら、予約もせずに断る（片付けが済めば頼み直せる）
    if (family.some((c) => runner.occupiedBy(c.id) === "held")) throw new Error(WORKPLACE_HELD_NOTE);
    if (!family.some((c) => c.id === chatId)) return this.perform(action, target, chatId);
    // 自分（自分の祖先なら子孫の自分も）は作業中なので、この作業が終わってから行う（行う前に送信待ちを止める = アーカイブ・削除するつもりのチャットで次の指示が勝手に動かないように）
    runner.reserveAtTurnEnd(chatId, { kind: action === "archive" ? "archive_chat" : "delete_chat", key: String(targetId), order: 30, label: `${label}の${CHAT_CLEANUP_ACTION_LABELS[action]}`, when: "any", pauseQueue: true, run: async () => this.runReserved(chatId, action, targetId) });
    return [
      `予約しました。このチャットの作業が終わったら、Kickoff が${label}${withOthers(family.length - 1)}を${CHAT_CLEANUP_ACTION_LABELS[action]}します。${pinnedIncludedNote(this.pinnedCount(target))}`,
      action === "archive" ? `利用者はサイドバーのアーカイブから戻せます。${ARCHIVED_EXPIRY_NOTE}` : `${TRASH_KEEP_DAYS} 日間はツールパネルの「ゴミ箱」から戻せます。`,
      "送信待ちが残っていれば止めておきます。予約したら、結果を返答で伝えて作業を終えてください。",
    ].join("\n");
  }

  /**
   * 利用者の操作として、子孫ごとアーカイブする・ゴミ箱へ入れる（スマホで頼んだワークツリーの片付けと、タスクの片付け。画面のアーカイブ・削除と同じ決まり。作業中・片付け中のものがあれば Conflict）。
   * アーカイブ済みのものをアーカイブするなら何もしない。own = 呼ぶ側が付けている片付け中の印（自分の片付けの中なので断られないように）
   */
  removeByUser(action: ChatRemoveAction, target: Chat, own?: WorkplaceHold): void {
    if (action === "archive" && target.archived_at !== null) return;
    this.perform(action, target, null, own);
  }

  /** 一緒に扱うチャット（子孫も。アーカイブなら、もうアーカイブしてあるものは数えない） */
  private familyOf(action: ChatRemoveAction, target: Chat): Chat[] {
    const family = [target, ...descendantsOf(this.deps.store.chats, target.id)];
    return action === "archive" ? family.filter((c) => c.archived_at === null) : family;
  }

  /** 一緒に扱うチャットのうち、固定しているものの数（固定も外れるので、AI の返答で利用者に伝えてもらう） */
  private pinnedCount(target: Chat): number {
    return pinnedInFamilies([target], (id) => descendantsOf(this.deps.store.chats, id));
  }

  /** その場で行う（作業中のものがあれば Conflict）。AI に返す文を返す */
  private perform(action: ChatRemoveAction, target: Chat, byChatId: number | null, own?: WorkplaceHold): string {
    const { store, runner, trashBin } = this.deps;
    const requireNoWork = (id: number, why: string) => runner.requireNoWork(id, why, own);
    const others = withOthers(this.familyOf(action, target).length - 1);
    const label = `チャット「${chatName(target, "ui")}」（ID ${target.id}）`;
    const pinned = this.pinnedCount(target);
    const released = pinned > 0 ? `固定していた ${pinned} 件は、固定も外れました。` : "";
    if (action === "archive") {
      // 子孫ごとしまう（作業中のものがあれば断る。決まりは PATCH /api/chats/:id と同じ update.ts）
      archiveChatFamily({ store, requireNoWork }, target);
      return `${label}${others}をアーカイブしました。${released}利用者はサイドバーのアーカイブから戻せます。${ARCHIVED_EXPIRY_NOTE}`;
    }
    trashChat({ store, trashBin, runner: { isBusy: (id) => runner.isBusy(id), reservationOf: (id) => runner.reservationOf(id), requireNoWork, forget: (id) => runner.forget(id) } }, target, { byChatId });
    return `${label}${others}を Kickoff のゴミ箱に入れました。${released}${TRASH_KEEP_DAYS} 日間はツールパネルの「ゴミ箱」から戻せます。`;
  }

  /** 予約を行う（頼んだチャットと一緒に扱うチャットがどれも作業中・作業場所の片付け中でなくなったら。結果は頼んだチャットのお知らせに残す） */
  private runReserved(chatId: number, action: ChatRemoveAction, targetId: number): "done" | "wait" {
    const { store, runner } = this.deps;
    if (!store.chats.get(chatId)) return "done";
    // 作業の終わりの知らせは、作業の後始末より先に届くので、作業中でなくなるまで待つ
    if (runner.isBusy(chatId)) return "wait";
    const target = store.chats.get(targetId);
    // 利用者が先にアーカイブした・消したなら、することはない
    if (!target || (action === "archive" && target.archived_at !== null)) return "done";
    if (this.familyOf(action, target).some((c) => runner.occupiedBy(c.id) !== null)) return "wait";
    try {
      const text = this.perform(action, target, chatId);
      // 消したチャットには残さない（ゴミ箱から戻したときに見える所がないため、残すのはアーカイブだけ）
      if (action === "archive" && store.chats.get(chatId)) store.events.add(chatId, { type: "notice", message: `予約どおり、${text}` });
    } catch (e) {
      store.events.add(chatId, { type: "notice", message: `予約した${CHAT_CLEANUP_ACTION_LABELS[action]}ができませんでした: ${errorMessage(e)}` });
    }
    return "done";
  }
}
