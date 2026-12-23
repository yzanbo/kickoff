import { EventEmitter } from "node:events";
import type { BusEvent, BusInput } from "@shared/foundation/contract";
import { noteSyncSince, syncStart } from "@/foundation/core/system/stallWatch";

/**
 * 配る前に通す工程（機能が use で登録する。例: chat の書きかけの返答をまとめる工程 `@/features/chat/core/deltaStage.ts`）。
 * 工程は知らない種類をそのまま通す
 */
export interface BusStage {
  /** 受け取ったら true（その場では配らない。あとで emit で、次の工程から通して配る） */
  accept?(event: BusInput, emit: (event: BusInput) => void): boolean;
  /** 配る直前に知らせを足し直す（offset を付けるなど） */
  track?(event: BusInput): BusEvent;
  /** ためているものをすぐ配る（コアを止めるとき） */
  flush?(): void;
}

/**
 * コア内の変更をクライアント（SSE）へ配る運び手。機能の言葉は持たず、配る前の工程（BusStage）を登録の順に通す。
 * 知らせはすべてここを通るので、どの購読者から見ても順は変わらない
 */
export class Bus {
  private readonly emitter = new EventEmitter();
  private readonly stages: BusStage[] = [];
  /** hold の間に出た知らせ（ためていないときは null） */
  private held: BusInput[] | null = null;

  constructor() {
    // 接続中のクライアント数ぶん購読が増えるため上限を外す
    this.emitter.setMaxListeners(0);
  }

  /** 配る前の工程を足す（登録の順に通す） */
  use(stage: BusStage): void {
    this.stages.push(stage);
  }

  publish(event: BusInput): void {
    if (this.held) this.held.push(event);
    else this.pass(event, 0);
  }

  /**
   * fn（同期）の間に出た知らせをためる。終わったら出た順に配り、投げたら捨てて投げ直す（DB が元に戻ったのに、画面だけ変わって見えないように）。
   * 入れ子なら外側にためる（内側だけの失敗は、内側の分だけを捨てる）。配る途中で受け手が投げても残りを配る（書いたものは確定しているので、失敗にしない）
   */
  hold<T>(fn: () => T): T {
    const outer = this.held;
    const mine: BusInput[] = [];
    this.held = mine;
    let result: T;
    try {
      result = fn();
      // 待つ間に、関係のない知らせまでためてしまう
      if (result instanceof Promise) throw new Error("hold に渡す処理は同期にしてください");
    } finally {
      this.held = outer;
    }
    if (outer) outer.push(...mine);
    else for (const event of mine) this.passSafely(event);
    return result;
  }

  private passSafely(event: BusInput): void {
    try {
      this.pass(event, 0);
    } catch (e) {
      console.error(`[core] 知らせ ${event.type} を配れませんでした`, e);
    }
  }

  /** ためているものをすぐ配る（コアを止めるとき） */
  flush(): void {
    for (const stage of this.stages) stage.flush?.();
  }

  /** from 番目の工程から通す（受け取った工程は、あとで次の工程から通す） */
  private pass(event: BusInput, from: number): void {
    for (let i = from; i < this.stages.length; i++) {
      if (this.stages[i].accept?.(event, (later) => this.pass(later, i + 1))) return;
    }
    this.deliver(event);
  }

  private deliver(event: BusInput): void {
    // 配る相手（SSE・通知など）の処理の合計を、詰まりの見張りに知らせる（system/stallWatch.ts）
    const start = syncStart();
    let out: BusInput = event;
    for (const stage of this.stages) if (stage.track) out = stage.track(out);
    this.emitter.emit("event", out);
    noteSyncSince(start, () => `bus:${event.type}`);
  }

  subscribe(listener: (event: BusEvent) => void): () => void {
    this.emitter.on("event", listener);
    return () => this.emitter.off("event", listener);
  }

  /** いま購読しているものの数（ほとんどは画面の SSE。性能の記録で、増え続けていないかを見る） */
  listenerCount(): number {
    return this.emitter.listenerCount("event");
  }
}
