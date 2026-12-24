// 別ウィンドウへの頼みの受け渡し（そのウィンドウのタブで開くなど）。開いたばかりのウィンドウは、受け始める前に送った知らせを落とすので、
// 頼んだウィンドウは「受け取った」が返るまで頼みを持ち、ウィンドウが「受け取れる」と知らせたら送り直す。宛先は文字で、意味は使う側が決める
import { realTimers, type Timers } from "@shared/foundation/time";
import { windowBus, type WindowBus } from "./windowBus";

declare module "./windowBus" {
  interface WindowMessageMap {
    /** 宛先のウィンドウへの頼み（id は頼みごとの印。送り直しで同じ頼みが 2 回届いても 1 回だけ行う） */
    windowRequest: { name: string; to: string; id: string; body: unknown };
    /** 宛先のウィンドウが受け取れるようになった（頼んだウィンドウは、受け取ったと返っていない頼みを送り直す） */
    windowRequestReady: { name: string; to: string };
    /** 宛先のウィンドウが受け取った（頼んだウィンドウは送り直しをやめる）。ok は受けたか（false = 受けられないので、頼んだ側に残す） */
    windowRequestTaken: { id: string; ok: boolean };
  }
}

export interface WindowRequests<Body> {
  /**
   * 頼む（宛先のウィンドウを開くのは呼ぶ側。開けない・もう閉じたら settle で外す）。
   * body は中身か、中身を作る関数（送り直すたびに作る。待っている間に変わるもの）。taken は宛先が受け取って開いたら true、宛先が断ったか settle で外したら false
   */
  send(to: string, body: Body | (() => Body)): { settle(): void; taken: Promise<boolean> };
  /** 宛先のウィンドウ: 受け始める（同じ頼みが 2 回届いても、開くのは 1 回。open が false を返したら断る）。やめるときは返り値を呼ぶ */
  receive(to: string, open: (body: Body) => boolean | void): () => void;
}

/** 頼みの種類 1 つ分を作る（name は種類の見分け。keepMs は、受け取られない頼みを持っておく上限。過ぎたものは送り直さずに外す。省けば、外すまで持つ） */
export function createWindowRequests<Body>(
  name: string,
  bus: WindowBus = windowBus,
  { keepMs = Infinity, now = realTimers.now }: { keepMs?: number; now?: Timers["now"] } = {},
): WindowRequests<Body> {
  const pending = new Map<string, { to: string; post(): void; until: number; onTaken(ok: boolean): void }>();
  let listening = false;
  const finish = (id: string, ok: boolean) => {
    const taken = pending.get(id);
    pending.delete(id);
    taken?.onTaken(ok);
  };
  /** 頼んだウィンドウの受け手は、初めて頼むときに付ける（読み込んだだけでは何もしない） */
  const listen = () => {
    if (listening) return;
    listening = true;
    bus.on("windowRequestReady", (m) => {
      if (m.name !== name) return;
      for (const [id, { to, post, until }] of [...pending]) {
        if (to !== m.to) continue;
        if (now() > until) finish(id, false);
        else post();
      }
    });
    bus.on("windowRequestTaken", (m) => finish(m.id, m.ok));
  };
  return {
    send(to, body) {
      listen();
      const id = crypto.randomUUID();
      const post = () => bus.post("windowRequest", { name, to, id, body: typeof body === "function" ? (body as () => Body)() : body });
      const taken = new Promise<boolean>((resolve) => pending.set(id, { to, post, until: now() + keepMs, onTaken: resolve }));
      // もう開いているウィンドウはこれで受け取る。新しく開くウィンドウは受け損ねるので、ready で送り直す
      post();
      return { settle: () => finish(id, false), taken };
    },
    receive(to, open) {
      const taken = new Map<string, boolean>();
      const off = bus.on("windowRequest", (m) => {
        if (m.name !== name || m.to !== to) return;
        const ok = taken.get(m.id) ?? open(m.body as Body) !== false;
        taken.set(m.id, ok);
        bus.post("windowRequestTaken", { id: m.id, ok });
      });
      bus.post("windowRequestReady", { name, to });
      return off;
    },
  };
}
