// 本体をつなぐ流れ: 頼む → Mac の画面で答えるのを待つ → 受け取ったトークンを保管する。登録できずに終わったら、本体の側に頼みも使われない端末も残さない（画面は app/pair.tsx）
import { realTimers, type Timers } from "@shared/foundation/time";
import type { PairingClaimResult, PairingPollResult } from "@shared/devices/types";
import { waitForPairing } from "./pairing";

type Approved = Extract<PairingPollResult, { status: "approved" }>;

/** 本体と保管庫への頼み */
export interface PairingCalls {
  claim(): Promise<PairingClaimResult>;
  poll(claim: PairingClaimResult): Promise<PairingPollResult>;
  withdraw(claim: PairingClaimResult): void;
  /** 受け取ったトークンを保管する */
  save(approved: Approved): Promise<void>;
}

/** 画面への知らせ（やめたあとは、どれも呼ばない） */
export interface PairingEvents {
  /** 本体が頼みを受けた（Mac の画面の答え待ち） */
  claimed(): void;
  /** 待っている間の通信の失敗（また聞けたら null） */
  told(error: string | null): void;
  /** 登録できずに終わった */
  failed(message: string): void;
  /** 登録できた */
  done(hostId: string): void;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * つなぎ始める（返す関数でやめる）。頼みの答えが届く前にやめたら、届いたときに取り下げる（取り下げる鍵は、その答えで初めて分かる）。
 * 承認されたあとにやめても、保管は最後まで行う（途中で止めると、本体に使われない端末だけが残る）
 */
export function startPairing(calls: PairingCalls, events: PairingEvents, timers: Pick<Timers, "timer"> = realTimers): () => void {
  let alive = true;
  let stopWaiting = () => {};
  const tell = (send: () => void) => {
    if (alive) send();
  };
  const settle = async (claim: PairingClaimResult, result: Exclude<PairingPollResult, { status: "pending" }>) => {
    if (result.status === "denied") return tell(() => events.failed("Mac の画面で断られました"));
    if (result.status === "expired") {
      // 承認の答えが途中で失われたときも expired になる。そのときは本体に端末ができているので、取り下げて消す
      calls.withdraw(claim);
      return tell(() => events.failed("期限が切れました。Mac の画面で番号を出し直してください"));
    }
    try {
      await calls.save(result);
    } catch (e) {
      calls.withdraw(claim);
      return tell(() => events.failed(`登録を保存できませんでした。Mac の画面で番号を出し直してください（${messageOf(e)}）`));
    }
    tell(() => events.done(result.host_id));
  };
  calls.claim().then(
    (claim) => {
      if (!alive) return calls.withdraw(claim);
      events.claimed();
      stopWaiting = waitForPairing(
        () => calls.poll(claim),
        (error) => tell(() => events.told(error)),
        (result) => void settle(claim, result),
        () => calls.withdraw(claim),
        timers,
      );
    },
    (e: unknown) => tell(() => events.failed(messageOf(e))),
  );
  return () => {
    alive = false;
    stopWaiting();
  };
}
