// 作業場所の片付け中の印と、「使い始めている」登録（メモリだけ。Kickoff を終えたら消える）。
// 片付け（ワークツリーを消す）は、確かめてから消し終えるまでに待ちが何度もある。その間に作業が始まる・新しいチャットがそのフォルダを使い始めると、
// 動いている作業のフォルダを消す・消えたフォルダを指すチャットができるので、片付ける側は印を付け、使い始める側は登録する。
// 付ける・登録するのはどちらも待ちを挟まないので、どちらかが必ず先になり、あとから来たほうが断られる
import path from "node:path";
import type { WorkplaceHold } from "@/features/chat/core/holdMark";
import { Conflict } from "@/foundation/core/errors";
import type { Clock } from "@/foundation/core/clock";
import type { Log } from "@/foundation/core/kernel";
import { WORKPLACE_HELD_NOTE, type Occupied } from "@shared/foundation/workplaceHold";

/** 印がこの時間たっても外れなければ、ログに書く（自動では外さない。片付けが遅いだけのときに外すと、守りたい事故がそのまま起きる） */
const SLOW_HOLD_MS = 60_000;

/** 片付け中・使い始めている途中なので断る（作業の終わりに予約した操作は、これを受けたら断らずに待つ） */
export class WorkplaceHeld extends Conflict {
  constructor(message: string = WORKPLACE_HELD_NOTE) {
    super(message);
  }
}

/** 印を付ける相手 */
export interface HoldTarget {
  /** 消すワークツリーの一番上のフォルダ */
  roots: readonly string[];
  /** 作業を始めさせないチャット（フォルダを使っているチャットは、呼ぶ側が集めて渡す） */
  chatIds: readonly number[];
  /** 自分の作業の終わりに片付けるチャット（AI の finish_worktree。このチャットだけは作業中に数えない） */
  settling?: number | null;
}

interface Entry {
  roots: readonly string[];
  chatIds: ReadonlySet<number>;
  /** 片付けが待っている再開を取り消したチャット（取り消したあとに届いた指示も、印を外したときに動かさない） */
  dropped: Set<number>;
}

const within = (root: string, folder: string) => folder === root || folder.startsWith(root + path.sep);
const overlaps = (a: string, b: string) => within(a, b) || within(b, a);

export class WorkplaceHolds {
  private readonly holds = new Map<WorkplaceHold, Entry>();
  /** 使い始めている途中のフォルダと、その数（同じフォルダを同時に使い始めてよい） */
  private readonly entering = new Map<string, number>();

  constructor(
    private readonly deps: {
      /** 作業中か（再開の指示を送り始めたところも数える。印を付けるとその再開が断られ、待ちが終わってしまうため） */
      working(chatId: number): boolean;
      /** 印が外れたチャットの、留めたものを見直す（dropped: 再開を取り消したチャットなので、留めたものも送らずに止める） */
      released(chatId: number, dropped: boolean): void;
      /** 片付け中かが変わった（作業中の様子を配り直す） */
      changed(chatId: number): void;
      /** 印か登録が外れた（待たせている予約をもう一度試す） */
      freed(): void;
      clock: Pick<Clock, "setTimeout" | "clearTimeout">;
      log?: Pick<Log, "warn">;
    },
  ) {}

  /** フォルダとチャットに印を付ける。ほかの印と重なる・フォルダを使い始めている途中なら WorkplaceHeld、チャットが作業中なら Conflict（どれも、何も付けない） */
  hold({ roots, chatIds, settling = null }: HoldTarget): WorkplaceHold {
    for (const entry of this.holds.values()) {
      if (chatIds.some((id) => entry.chatIds.has(id)) || roots.some((root) => entry.roots.some((r) => overlaps(r, root)))) throw new WorkplaceHeld();
    }
    if ([...this.entering.keys()].some((folder) => roots.some((root) => within(root, folder)))) {
      throw new WorkplaceHeld("このワークツリーを使い始めているチャットがあります。始まってから、もう一度行ってください");
    }
    if (chatIds.some((id) => id !== settling && this.deps.working(id))) throw new Conflict("作業中のチャットがあります。終わってから行ってください");
    const slow = this.deps.clock.setTimeout(() => {
      this.deps.log?.warn(`作業場所の片付けが ${SLOW_HOLD_MS / 1000} 秒たっても終わりません（フォルダ ${roots.join("、") || "なし"}・チャット ${[...chatIds].join("、") || "なし"}）`);
    }, SLOW_HOLD_MS);
    const dropped = new Set<number>();
    const hold: WorkplaceHold = {
      release: () => {
        if (!this.holds.delete(hold)) return;
        this.deps.clock.clearTimeout(slow);
        for (const id of new Set(chatIds)) {
          this.deps.changed(id);
          this.deps.released(id, dropped.has(id));
        }
        this.deps.freed();
      },
    };
    this.holds.set(hold, { roots, chatIds: new Set(chatIds), dropped });
    for (const id of new Set(chatIds)) this.deps.changed(id);
    return hold;
  }

  /** 片付けが、このチャットの待っている再開を取り消した（waitingWork.ts の dropWaiting） */
  keepDropped(hold: WorkplaceHold, chatId: number): void {
    this.holds.get(hold)?.dropped.add(chatId);
  }

  /**
   * そのフォルダを使い始める（片付け中なら WorkplaceHeld。本体 = null・空なら何もしない）。フォルダがあるかを確かめるより先に呼び、
   * チャットの行を書き終えたら（失敗でも）返した関数で外す。先に確かめると、確かめてから登録するまでの間に消される
   */
  enter(folder: string | null | undefined): () => void {
    if (!folder) return () => {};
    for (const entry of this.holds.values()) if (entry.roots.some((root) => within(root, folder))) throw new WorkplaceHeld();
    this.entering.set(folder, (this.entering.get(folder) ?? 0) + 1);
    let entered = true;
    return () => {
      if (!entered) return;
      entered = false;
      const left = (this.entering.get(folder) ?? 1) - 1;
      if (left > 0) this.entering.set(folder, left);
      else this.entering.delete(folder);
      this.deps.freed();
    };
  }

  /** 使い始める手順の全体（フォルダがあるかの確かめから、チャットの行を書き終えるまで）を、登録で包む */
  async whileEntering<T>(folder: string | null | undefined, fn: () => Promise<T>): Promise<T> {
    const entered = this.enter(folder);
    try {
      return await fn();
    } finally {
      entered();
    }
  }

  /** 印の付いたチャットか（own = 片付けている自分の印は数えない） */
  heldChat(chatId: number, own?: WorkplaceHold): boolean {
    for (const [hold, entry] of this.holds) if (hold !== own && entry.chatIds.has(chatId)) return true;
    return false;
  }
}

/** チャットに触れない理由があれば断る（作業中なら busyMessage、片付け中なら共通の文）。どれかに触る前に、全部を見るときに使う */
export function requireFree(chatIds: readonly number[], occupiedBy: (chatId: number) => Occupied | null, busyMessage: string): void {
  const reasons = chatIds.map(occupiedBy);
  if (reasons.includes("busy")) throw new Conflict(busyMessage);
  if (reasons.includes("held")) throw new WorkplaceHeld();
}
