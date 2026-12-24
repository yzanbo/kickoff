// メインのウィンドウの値の写しを、別ウィンドウが読み続ける仕組み（種類の follow。サイドバーの別ウィンドウの、下書きの行・開いている子チャット）
import { realTimers, type Timers } from "@shared/foundation/time";
import { popoutKindOf, type PopoutKind } from "@/foundation/ui/navigation/popout";
import { onWindowMessage, postWindowMessage, type WindowMessageMap } from "@/foundation/ui/navigation/windowBus";

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** メインのウィンドウの値の写し（種類の follow の publish。開いている間、変わるたびに送る） */
    popoutFollow: { kind: string; snapshot: unknown };
  }
}

/** 続けて変わったときに 1 回にまとめる間（メインのウィンドウが裏にあっても止まらないよう、rAF ではなく時計で） */
const FOLLOW_DELAY_MS = 50;

/** メインのウィンドウ: 種類の follow の写しを送り、元が変わるたびに（まとめて）送り直す。やめるときは返り値を呼ぶ */
export function publishFollow(
  kind: PopoutKind["kind"],
  post: (message: WindowMessageMap["popoutFollow"]) => void = (m) => postWindowMessage("popoutFollow", m),
  timers: Pick<Timers, "timer"> = realTimers,
): () => void {
  const follow = popoutKindOf(kind)?.follow;
  if (!follow) return () => {};
  let cancel: (() => void) | undefined;
  const send = () => {
    cancel = undefined;
    post({ kind, snapshot: follow.publish() });
  };
  send();
  const off = follow.watch(() => {
    cancel ??= timers.timer(send, FOLLOW_DELAY_MS);
  });
  return () => {
    off();
    cancel?.();
  };
}

/** 別ウィンドウ: メインのウィンドウから届く種類の follow の写しを受け取る。やめるときは返り値を呼ぶ */
export function followMain(kind: PopoutKind["kind"]): () => void {
  const follow = popoutKindOf(kind)?.follow;
  if (!follow) return () => {};
  const end = follow.begin();
  const off = onWindowMessage("popoutFollow", (m) => {
    if (m.kind === kind) follow.apply(m.snapshot);
  });
  return () => {
    off();
    end();
  };
}
