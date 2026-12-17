// 右の欄で見えている子チャットを、パネルを自分で持つ別ウィンドウ（ツールパネルの別ウィンドウ・画面だけの別ウィンドウ）へ届ける。
// サイドバーの別ウィンドウの panelFollow は、受けたウィンドウのパネルを写しの店にする（setPanelReplica）ので、自分のパネルを操作するこれらのウィンドウには付けられない
import { useEffect } from "react";
import { parsePopout } from "@/foundation/ui/navigation/popout";
import { onWindowMessage, postWindowMessage, type WindowMessageMap } from "@/foundation/ui/navigation/windowBus";
import { createCell } from "@/foundation/ui/store";
import { subscribePanels } from "@/features/panel/ui";
import { visibleChildrenByRoot } from "./panelFollow";

type VisibleChildChatsMessage = WindowMessageMap["visibleChildChats"];

/** 届いた並び（いちばん上のチャットの ID → 子チャットの ID の並び。null = 受けていないウィンドウで、このウィンドウのパネルから読む） */
const received = createCell<Readonly<Record<number, readonly number[]>> | null>(null);

/** 届いた並び（受けていないウィンドウは null） */
export const receivedVisibleChildren = (): Readonly<Record<number, readonly number[]>> | null => received.get();

/** 届いた並びが変わったら listener を呼ぶ */
export const subscribeReceivedVisibleChildren = (listener: () => void): (() => void) => received.subscribe(listener);

/**
 * メインのウィンドウ: いまの並びを送り、変わるたびにすぐ送る。やめるときは返り値を呼ぶ。
 * publishFollow のように時計でまとめない: 子チャットを開く操作は右の欄を先に変え、中央の URL（mainRoute）が後から届くので、
 * すぐ送れば別ウィンドウでは中央が親に変わった描画で親と子が同時に見える（まとめると子が後から見え、見えているチャットが 2 回に分かれて変わる）
 */
export function publishVisibleChildChats(post: (message: VisibleChildChatsMessage) => void = (m) => postWindowMessage("visibleChildChats", m)): () => void {
  // 前に送った並び（同じなら送らない。null = まだ送っていないので、始めたときは必ず送る = ウィンドウを開いた直後の今の値）
  let sent: string | null = null;
  const send = () => {
    const children = visibleChildrenByRoot();
    const text = JSON.stringify(children);
    if (text === sent) return;
    sent = text;
    post({ children });
  };
  send();
  return subscribePanels(send);
}

/**
 * 別ウィンドウ: 届いた並びを受ける（受けている間、useVisibleChildChats はこれを読む）。やめると受けていないウィンドウに戻る。
 * listen は知らせの受け方（テストは偽物を渡す）
 */
export function receiveVisibleChildChats(
  listen: (handler: (message: VisibleChildChatsMessage) => void) => () => void = (handler) => onWindowMessage("visibleChildChats", handler),
): () => void {
  const off = listen((m) => received.set(m.children));
  return () => {
    off();
    received.set(null);
  };
}

/** 殻の hook: ツールパネルの別ウィンドウと画面だけの別ウィンドウだけで受ける（ほかの別ウィンドウは送るのが止まると古い並びが残るため受けない） */
export function useVisibleChildChatsReceiver(): void {
  useEffect(() => {
    const kind = parsePopout(location.hash)?.kind;
    if (kind !== "side" && kind !== "view") return;
    return receiveVisibleChildChats();
  }, []);
}
