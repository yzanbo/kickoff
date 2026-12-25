// 外から頼まれた 1 件（画面でその 1 件を開く頼みなど）を受け取って覚え、読み込みが済んでから 1 回当てる。
// 頼みは渡した側が受け取られたらすぐ片付けるので、受ける部品が覚えておく
import { useEffect, useEffectEvent, useState } from "react";

export interface PendingRequestOptions<T> {
  /** 当てる（まだ当てられない読み込み中は false を返し、data が変わったときに呼び直される。true で済み、覚えたものを捨てる） */
  apply(wanted: T): boolean;
  /** apply が読む値（変わったら当て直す。読み込んだ一覧など。いくつかなら配列で） */
  data?: unknown;
  /** 受け取ったときに 1 回呼ぶ（頼みを片付ける・当てる前の支度） */
  onReceive?(wanted: T): void;
}

/**
 * 頼まれたもの（request。新しい値が来るたびに 1 回）を受け取って覚え、apply が済んだと返すまで、data が変わるたびに当て直す。
 * 同じものをもう一度頼まれても当て直すよう、受け取るたびに新しい箱に入れる。部品を外したら（画面を閉じたら）待つのをやめる
 */
export function usePendingRequest<T>(request: T | undefined, { apply, data, onReceive }: PendingRequestOptions<T>): void {
  const [pending, setPending] = useState<{ wanted: T } | null>(null);
  const receive = useEffectEvent((wanted: T) => {
    setPending({ wanted });
    onReceive?.(wanted);
  });
  // 残す: ほかの画面からの頼みを受け取る、ただ 1 つの所（受け取ったことを、頼みを持つ店へ知らせる）
  useEffect(() => {
    if (request !== undefined) receive(request);
  }, [request]);
  const attempt = useEffectEvent((wanted: T) => {
    if (apply(wanted)) setPending(null);
  });
  // 残す: 受け取った頼みを、読み込みが済んでから画面に当てる（当て方は使う側が渡し、外の物も動かす）
  useEffect(() => {
    if (pending) attempt(pending.wanted);
  }, [pending, data]);
}
