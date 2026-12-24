// ウィンドウの間の知らせの偽物（テストからだけ使う。テストの Node では、本物の通り道 BroadcastChannel は作らない）
import { createWindowBus, type WindowBus } from "@/foundation/ui/navigation/windowBus";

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
