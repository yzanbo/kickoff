// 先に送られた頼みを受けきるまで待つ。コアに印を送り、同じつなぎで返ってくるのを待つ（順に届くので、返事より先に送られた「閉じる」は先に着く）。
// SQLite の文はワーカーを止めて流れるので、その間に「書き込み」と「閉じる」が続けてたまる。書き込みを受けてすぐ流すと、もう閉じた接続で書き込む。
// Electron の MessagePort はたまった分を 1 通ずつ別の回で届けるので、setImmediate などで数回待つだけでは受けきれない
import type { PingEvent } from "@shared/database/workerProtocol";

export interface CatchUp {
  /** いままでに送られた頼みを受けきるまで待つ */
  wait(): Promise<void>;
  /** コアの返事を受ける */
  receive(id: number): void;
}

export function createCatchUp(send: (event: PingEvent) => void): CatchUp {
  let nextId = 1;
  const waiting = new Map<number, () => void>();
  return {
    wait: () =>
      new Promise((resolve) => {
        const id = nextId++;
        waiting.set(id, resolve);
        send({ event: "ping", id });
      }),
    receive: (id) => {
      waiting.get(id)?.();
      waiting.delete(id);
    },
  };
}
