// 別ウィンドウへの頼みの受け渡し（そのウィンドウのタブで開くなど）。開いたばかりのウィンドウは、受け始める前に送った知らせを落とすので、
// 頼んだウィンドウは「受け取った」が返るまで頼みを持ち、ウィンドウが「受け取れる」と知らせたら送り直す。宛先は文字で、意味は使う側が決める
import { onWindowMessage, postWindowMessage, type WindowMessageMap } from "./windowBus";

declare module "./windowBus" {
  interface WindowMessageMap {
    /** 宛先のウィンドウへの頼み（id は頼みごとの印。送り直しで同じ頼みが 2 回届いても 1 回だけ行う） */
    windowRequest: { name: string; to: string; id: string; body: unknown };
    /** 宛先のウィンドウが受け取れるようになった（頼んだウィンドウは、受け取ったと返っていない頼みを送り直す） */
    windowRequestReady: { name: string; to: string };
    /** 宛先のウィンドウが受け取った（頼んだウィンドウは送り直しをやめる） */
    windowRequestTaken: { id: string };
  }
}

/** 知らせの送り受け（テストは偽の通り道の createWindowBus を渡す） */
interface RequestBus {
  post<K extends keyof WindowMessageMap & string>(type: K, payload: WindowMessageMap[K]): void;
  on<K extends keyof WindowMessageMap & string>(type: K, handler: (payload: WindowMessageMap[K]) => void): () => void;
}

export interface WindowRequests<Body> {
  /** 頼む（宛先のウィンドウを開くのは呼ぶ側。開けなければ settle で外す）。taken は宛先が受け取って開いたあとに済む（受け取られなければ済まない） */
  send(to: string, body: Body): { settle(): void; taken: Promise<void> };
  /** 宛先のウィンドウ: 受け始める（同じ頼みが 2 回届いても、開くのは 1 回）。やめるときは返り値を呼ぶ */
  receive(to: string, open: (body: Body) => void): () => void;
}

/** 頼みの種類 1 つ分を作る（name は種類の見分け） */
export function createWindowRequests<Body>(name: string, bus: RequestBus = { post: postWindowMessage, on: onWindowMessage }): WindowRequests<Body> {
  const pending = new Map<string, { request: WindowMessageMap["windowRequest"]; onTaken(): void }>();
  let listening = false;
  /** 頼んだウィンドウの受け手は、初めて頼むときに付ける（読み込んだだけでは何もしない） */
  const listen = () => {
    if (listening) return;
    listening = true;
    bus.on("windowRequestReady", (m) => {
      if (m.name !== name) return;
      for (const { request } of pending.values()) if (request.to === m.to) bus.post("windowRequest", request);
    });
    bus.on("windowRequestTaken", (m) => {
      const taken = pending.get(m.id);
      pending.delete(m.id);
      taken?.onTaken();
    });
  };
  return {
    send(to, body) {
      listen();
      const request = { name, to, id: crypto.randomUUID(), body };
      const taken = new Promise<void>((resolve) => pending.set(request.id, { request, onTaken: resolve }));
      // もう開いているウィンドウはこれで受け取る。新しく開くウィンドウは受け損ねるので、ready で送り直す
      bus.post("windowRequest", request);
      return { settle: () => void pending.delete(request.id), taken };
    },
    receive(to, open) {
      const taken = new Set<string>();
      const off = bus.on("windowRequest", (m) => {
        if (m.name !== name || m.to !== to) return;
        if (!taken.has(m.id)) {
          taken.add(m.id);
          open(m.body as Body);
        }
        bus.post("windowRequestTaken", { id: m.id });
      });
      bus.post("windowRequestReady", { name, to });
      return off;
    },
  };
}
