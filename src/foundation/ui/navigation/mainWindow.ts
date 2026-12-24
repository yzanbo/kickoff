// 別ウィンドウからメインのウィンドウへの頼み（メインの会話・チャット欄・ファイルの画面を動かす、アプリのダイアログを開くなど）。
// ウィンドウの間の知らせは、メインのウィンドウを閉じている・読み込んでいる途中だと落ちるので、受け取ったと返るまで頼みを持ち、受けられるようになったら送り直す（windowRequests）。
// メインのウィンドウは、届いた頼みをふつうの知らせと同じ受け手（onWindowMessage）に配る
import { realTimers, type Timers } from "@shared/foundation/time";
import { windowBus, type WindowBus, type WindowMessageMap, type WindowMessageType } from "./windowBus";
import { createWindowRequests } from "./windowRequests";

declare module "./windowBus" {
  interface WindowMessageMap {
    /** メインのウィンドウに重ねて開いているものを閉じて、画面を見せる（受けるのは popoutNavigation.ts の receiveForwarded） */
    revealPage: null;
  }
}

/**
 * 頼みの見せ方。page = 画面を替える（重ねて開いている設定などを先に閉じて、前に出す）/ over = 上に重ねて開く（閉じずに前に出す）/
 * receiver = どのウィンドウに見せるかを受け手が決める（閉じるのも前に出すのも受け手。メインのウィンドウは、閉じているときだけ開く）
 */
type MainShow = "page" | "over" | "receiver";

/** 頼みの中身（知らせの種類と中身） */
interface MainRequest {
  type: WindowMessageType;
  payload: unknown;
  show: MainShow;
}

/** 頼みの宛先の名前（メインのウィンドウは 1 つだけ） */
const MAIN = "main";
/** 受け取られない頼みを持っておく上限（ミリ秒）。メインのウィンドウが準備を終えずに閉じたあと、ずっと後に開いたときに、前の頼みが動かないようにする */
export const MAIN_KEEP_MS = 30_000;

/** 頼む関数と受ける関数を作る（アプリではこのモジュールの 1 つだけ。テストは偽の通り道と時計で作る） */
export function createMainWindow(bus: WindowBus = windowBus, { now }: Pick<Timers, "now"> = realTimers) {
  const requests = createWindowRequests<MainRequest>(MAIN, bus, { keepMs: MAIN_KEEP_MS, now });
  let last: Promise<boolean> = Promise.resolve(true);
  return {
    /** 頼む（payload は中身か、送るたびに中身を作る関数）。受け取られたら true、持っておく上限を過ぎて送り直すのをやめたら false */
    ask<K extends WindowMessageType>(type: K, payload: WindowMessageMap[K] | (() => WindowMessageMap[K]), { show = "page" }: { show?: MainShow } = {}): Promise<boolean> {
      last = requests.send(MAIN, () => ({ type, payload: typeof payload === "function" ? payload() : payload, show })).taken;
      const windows = window.kickoff?.windows;
      void (show === "receiver" ? windows?.openMain() : windows?.focusMain());
      return last;
    },
    /** いちばん新しい頼みが受け取られたか（受け取るのは頼んだ順なので、これが済めば全部済んでいる。頼んでいなければ、すぐ true） */
    lastTaken: (): Promise<boolean> => last,
    /** メインのウィンドウ: 頼みを受け始める（受け手を付け終え、受け手の読むものがそろってから）。やめるときは返り値を呼ぶ */
    receive: (): (() => void) =>
      requests.receive(MAIN, ({ type, payload, show }) => {
        // 替わった画面が、メインで開いたままの設定などの後ろに隠れないように、先に閉じる
        if (show === "page") bus.deliver("revealPage", null);
        bus.deliver(type, payload as never);
      }),
  };
}

/** このアプリのメインのウィンドウへの頼み */
const main = createMainWindow();

/** メインのウィンドウに頼み、受け取られたかを返す（閉じていれば開き、受けられるようになってから届ける。このウィンドウを閉じる前に待つとき） */
export const askMainWindow = main.ask;

/** メインのウィンドウに頼む（受け取られたかは見ない） */
export function postToMainWindow<K extends WindowMessageType>(type: K, payload: WindowMessageMap[K], opts?: { show?: MainShow }): void {
  void main.ask(type, payload, opts);
}

/** このウィンドウからの頼みが、すべて受け取られたか（このウィンドウを閉じる前に待つ。閉じると、まだ届いていない頼みも一緒になくなる） */
export const mainWindowTook = main.lastTaken;

/** メインのウィンドウ: 別ウィンドウからの頼みを受け始める */
export const receiveMainRequests = main.receive;

/**
 * どのウィンドウにも知らせて、メインのウィンドウを前に出す（チャットの画面を描いているウィンドウが受けるもの。チャットの画面は、チャットの別ウィンドウにもある）。
 * 閉じていたメインのウィンドウには届かない（開いたばかりでは、そのチャットの画面がない）
 */
export function postToChatScreens<K extends WindowMessageType>(type: K, payload: WindowMessageMap[K]): void {
  windowBus.post("revealPage", null);
  windowBus.post(type, payload);
  void window.kickoff?.windows.focusMain();
}
