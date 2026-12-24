// ウィンドウの間の知らせの偽物（テストからだけ使う。テストの Node では、本物の通り道 BroadcastChannel は作らない）
import { popoutKey, type PopoutRoute } from "@/foundation/ui/navigation/popout";
import { createWindowBus, type WindowBus } from "@/foundation/ui/navigation/windowBus";
import { createWindowRequests } from "@/foundation/ui/navigation/windowRequests";

interface Message {
  type: string;
  payload: unknown;
}

/** 偽の通り道につないだウィンドウ 1 つ（sent は、このウィンドウが送ったもの） */
interface FakeWindow extends WindowBus {
  readonly sent: readonly Message[];
}

/** いくつかのウィンドウを偽の通り道でつなぐ。join で 1 つ増やす（送ったものは、すぐにほかのウィンドウだけへ届く） */
export function fakeWindows(): { join(): FakeWindow } {
  type Listener = (e: MessageEvent<Message>) => void;
  const windows: Listener[][] = [];
  return {
    join() {
      const own: Listener[] = [];
      const sent: Message[] = [];
      windows.push(own);
      const bus = createWindowBus({
        postMessage: (data) => {
          const message = data as Message;
          sent.push(message);
          for (const listeners of windows) if (listeners !== own) for (const listener of listeners) listener({ data: message } as MessageEvent<Message>);
        },
        addEventListener: (_type, listener) => void own.push(listener),
      });
      return { ...bus, sent };
    },
  };
}

/** ほかのウィンドウ（bus）で、もう開いている別ウィンドウの行き先 route をまた開いたときに届くもの（openPopout が送る頼みと同じ）を送る。返り値は受け取ったか */
export const reopenPopout = (bus: WindowBus, route: PopoutRoute): Promise<boolean> => createWindowRequests<PopoutRoute>("popoutReopened", bus).send(popoutKey(route), route).taken;
