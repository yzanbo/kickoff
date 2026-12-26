// もうすぐ消えるチャットの一覧と片付け。判定は plan.ts、ここは DB と作業中の様子を読んで渡し、結果のとおりに一覧を配ってゴミ箱に入れる
import type { BusEvent } from "@shared/foundation/contract";
import { localDateOf } from "@shared/foundation/localDate";
import { failureRemains } from "@shared/chat/state";
import { isClosedState } from "@shared/chat/chatTask";
import { chatName, type Chat } from "@shared/chat/types";
import type { ChatExpiryItem, ChatExpiryTrashResult } from "@shared/chatExpiry/types";
import type { Kernel } from "@/foundation/core/kernel";
import { tx } from "@/foundation/core/db/tx";
import { createPoller, type Poller } from "@/foundation/core/watch/poller";
import type { TimerHandle } from "@/foundation/core/clock";
import type { ChatApi } from "@/features/chat/core/index";
import { createNoticeStore } from "./db/notices";
import { expiryStateOf, expiryUnits, type ExpiryState, type ExpiryUnit } from "./plan";

/** 一覧に入れる・自動で消すのを確かめる間隔（日付が変わってから、遅くとも 1 時間で動く） */
const SWEEP_MS = 60 * 60 * 1000;
/** 続けて来たチャットの知らせを、1 回の計算にまとめる */
const SETTLE_MS = 50;
/** 自動で消すとき、この数の組ごとにほかの処理へ順番を渡す */
const TRASH_BATCH = 20;

export type ExpiryChatApi = Pick<ChatApi, "store" | "runner" | "approvals" | "requireTaskOf" | "trashChat">;

/** 一覧に出す組と、その状態 */
interface Judged {
  unit: ExpiryUnit;
  state: Exclude<ExpiryState, { state: "keep" }>;
}

export class ExpiryKeeper {
  private readonly notices;
  private readonly poller: Poller;
  private items: ChatExpiryItem[] = [];
  /** 一覧の組のどれかに入っているチャット（この知らせが来たら計算し直す） */
  private watched = new Set<number>();
  private pending: TimerHandle | null = null;
  private unsubscribe: (() => void) | null = null;
  private stopped = false;

  constructor(
    private readonly k: Pick<Kernel, "db" | "bus" | "clock" | "log">,
    private readonly chat: ExpiryChatApi,
  ) {
    this.notices = createNoticeStore(k.db);
    this.poller = createPoller({ intervalMs: SWEEP_MS, runAtStart: true, clock: k.clock, run: () => this.sweep(), onError: (e) => k.log.warn("古いチャットの片付けに失敗しました", e) });
  }

  start(): void {
    this.unsubscribe = this.k.bus.subscribe((event) => this.onEvent(event));
    this.poller.start();
  }

  stop(): void {
    this.stopped = true;
    this.poller.stop();
    this.unsubscribe?.();
    this.k.clock.clearTimeout(this.pending);
    this.pending = null;
  }

  list(): ChatExpiryItem[] {
    // 知らせを受けてまだ計算していなければ、いま計算する
    if (this.pending !== null) this.refresh("listed");
    return this.items;
  }

  /** 日付の来た組を一覧に入れ、確認なしで消える組のうち 7 日たったものをゴミ箱に入れる */
  private async sweep(): Promise<void> {
    /** 入れられなかった組（次の回にまた試す。同じ回で繰り返さない） */
    const failed = new Set<number>();
    while (!this.stopped) {
      // 判定からゴミ箱に入れるまでの間に待ちを挟まない（調べたあとで作業が始まるすき間を作らない）。続きは判定し直してから
      const due = this.refresh("all").filter(({ unit, state }) => unit.kind === "auto" && state.state === "due" && !failed.has(unit.rootId));
      if (due.length === 0) return;
      for (const { unit } of due.slice(0, TRASH_BATCH)) if (this.trashUnit(unit) === null) failed.add(unit.rootId);
      await this.k.clock.sleep(0);
    }
  }

  /**
   * あと 30 日残す（一緒に数える組の全員を、いまから数え直す）。対象外か（固定・タスクなど）は見ない:
   * 残す向きの操作なので、一時的に読めないだけで何も書かずに終わらせない
   */
  keep(chatIds: readonly number[]): void {
    const at = this.k.clock.iso();
    const ids = this.units(this.chat.store.chats.list({ includeArchived: true })).flatMap((unit) => (chatIds.includes(unit.rootId) ? unit.memberIds : []));
    tx(this.k.db, () => this.chat.store.chats.keep(ids, at));
    this.refresh("listed");
  }

  /** 確認を待っている組をゴミ箱に入れる（対象でなくなっていた・入れられなかった組は kept で返す） */
  trash(chatIds: readonly number[]): ChatExpiryTrashResult {
    const waiting = this.judgedOf(chatIds).filter(({ unit, state }) => unit.kind === "confirm" && state.state === "due");
    /** ゴミ箱に入ったチャット（一緒に入った、別の組の子孫も） */
    const gone = new Set<number>();
    const trashed = waiting.flatMap(({ unit }) => {
      const trashId = this.trashUnit(unit);
      if (trashId !== null) for (const id of [unit.rootId, ...unit.alsoTrashedIds]) gone.add(id);
      return trashId === null ? [] : [{ chat_id: unit.rootId, trash_id: trashId }];
    });
    this.refresh("listed");
    return { trashed, kept: [...new Set(chatIds)].filter((id) => !gone.has(id)) };
  }

  /** 左上の行が見えていた（一覧に出ている、確認なしで消える組だけを数える） */
  seen(chatIds: readonly number[]): void {
    const listed = this.judgedOf(chatIds);
    const today = this.today();
    tx(this.k.db, () => {
      for (const { unit } of listed) if (unit.kind === "auto") this.notices.seen(unit.rootId, today);
    });
  }

  private units(chats: readonly Chat[]): ExpiryUnit[] {
    const keptFrom = this.chat.store.chats.keptFrom();
    return expiryUnits(chats.map(({ id, parent_chat_id, active_at, archived_at }) => ({ id, parent_chat_id, active_at, archived_at, kept_from: keptFrom.get(id) ?? null })));
  }

  private today(): string {
    return localDateOf(new Date(this.k.clock.now()));
  }

  /** 選んだ組のうち、いま判定し直しても一覧に残るもの */
  private judgedOf(chatIds: readonly number[]): Judged[] {
    const wanted = new Set(chatIds);
    return this.refresh("listed").filter(({ unit }) => wanted.has(unit.rootId));
  }

  /** 組をゴミ箱に入れる（入れた行の ID。入れられなければ null） */
  private trashUnit(unit: ExpiryUnit): string | null {
    const chat = this.chat.store.chats.get(unit.rootId);
    if (!chat) return null;
    try {
      return this.chat.trashChat(chat);
    } catch (e) {
      this.k.log.warn(`古いチャット ${unit.rootId} をゴミ箱に入れられませんでした`, e);
      return null;
    }
  }

  private onEvent(event: BusEvent): void {
    const id = event.type === "chat" ? event.chat.id : event.type === "chat_deleted" ? event.id : null;
    if (id === null || !this.watched.has(id) || this.pending !== null) return;
    this.pending = this.k.clock.setTimeout(() => {
      try {
        this.refresh("listed");
      } catch (e) {
        this.k.log.warn("もうすぐ消えるチャットを調べ直せませんでした", e);
      }
    }, SETTLE_MS);
  }

  /**
   * 判定し直して一覧と 7 日の数えを合わせ、変わっていれば知らせる。scope: all = 日付の来た組を足す（起動したときと 1 時間ごと）/
   * listed = いま一覧にある組だけを見る（操作のすぐあとに外す。新しくは足さない）
   */
  private refresh(scope: "all" | "listed"): Judged[] {
    this.k.clock.clearTimeout(this.pending);
    this.pending = null;
    const chats = this.chat.store.chats.list({ includeArchived: true });
    const byId = new Map(chats.map((c) => [c.id, c]));
    const units = this.units(chats);
    const notices = this.notices.all();
    const today = this.today();
    const shown = new Set(this.items.map((item) => item.chat_id));
    const waiting = this.waitingChats();
    const judged: Judged[] = [];
    /** 7 日の数えを消さない組 */
    const counting = new Set<number>();
    for (const unit of units) {
      const state = expiryStateOf(unit, notices.get(unit.rootId) ?? null, today);
      if (state.state === "keep") continue;
      if (scope === "listed" && !shown.has(unit.rootId)) {
        // 一覧に足すのは次の片付けに任せる（起動し直してまだ一覧を作っていない間に、前の数えを消さない）
        counting.add(unit.rootId);
        continue;
      }
      const family = [...unit.memberIds, ...unit.alsoTrashedIds].flatMap((id) => byId.get(id) ?? []);
      try {
        if (family.some((c) => c.pinned || waiting.has(c.id) || this.chat.runner.occupiedBy(c.id) !== null || this.chat.runner.reservationOf(c.id) !== null || this.hasOpenTask(c))) continue;
      } catch (e) {
        // 読めないのに「タスクがない」とみなして消さない。一時的な失敗で 7 日を数え直すといつまでも消えないので、数えは残す
        this.k.log.warn(`チャット ${unit.rootId} を消してよいか調べられませんでした`, e);
        counting.add(unit.rootId);
        continue;
      }
      if (unit.kind === "auto") counting.add(unit.rootId);
      judged.push({ unit, state });
    }
    tx(this.k.db, () => {
      for (const { unit } of judged) if (unit.kind === "auto" && notices.get(unit.rootId)?.basis !== unit.basis) this.notices.open(unit.rootId, unit.basis, today);
      // 固定した・タスクを未完了に戻したなど、数え始めた日時が変わらない変化でも、一覧から外れたら数え直す
      for (const id of notices.keys()) if (!counting.has(id)) this.notices.remove(id);
    });
    this.show(judged, byId);
    return judged;
  }

  private hasOpenTask(chat: Chat): boolean {
    const task = this.chat.requireTaskOf(chat);
    return task !== null && !isClosedState(task.state);
  }

  /** 答えを待っている承認・質問か、送信待ちのあるチャット（使用枠の上限で止まったあとの問いは、作業中には数えない） */
  private waitingChats(): Set<number> {
    const ids = new Set(this.chat.approvals.list().map((a) => a.chat_id));
    for (const { chatId, box } of this.chat.store.outbox.list()) if (box.now.length > 0 || box.later.length > 0) ids.add(chatId);
    return ids;
  }

  private show(judged: readonly Judged[], byId: ReadonlyMap<number, Chat>): void {
    const items = judged.flatMap((j) => itemOf(j, byId)).sort((a, b) => a.days_left - b.days_left || a.chat_id - b.chat_id);
    this.watched = new Set(items.flatMap((item) => [item.chat_id, ...item.descendant_ids]));
    if (JSON.stringify(items) === JSON.stringify(this.items)) return;
    this.items = items;
    this.k.bus.publish({ type: "chat_expiry", count: items.length });
  }
}

function itemOf({ unit, state }: Judged, byId: ReadonlyMap<number, Chat>): ChatExpiryItem[] {
  const root = byId.get(unit.rootId);
  if (!root) return [];
  const ids = [...unit.memberIds, ...unit.alsoTrashedIds];
  const family = ids.flatMap((id) => byId.get(id) ?? []);
  return [
    {
      chat_id: root.id,
      title: chatName(root, "ui"),
      project_id: root.project_id,
      note_path: root.note_path,
      kind: unit.kind,
      days_left: state.state === "due" ? 0 : state.daysLeft,
      descendant_ids: ids.filter((id) => id !== root.id),
      archived_descendants: unit.alsoTrashedIds.length,
      unread: family.some((c) => c.unread),
      failed: family.some(failureRemains),
    },
  ];
}
