// ターミナル 1 つのつながりの持ち主（純粋。React・React Native を読まない）: シェルに WebSocket でつなぎ、切れたらつなぎ直す。画面は app/[host]/terminal/[key].tsx
import type { TerminalClientMessage, TerminalServerMessage } from "@shared/terminal/types";
import { realTimers, type Timers } from "@shared/foundation/time";
import type { HostLink } from "./hostQuery";

const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 30_000;

export interface TerminalSize {
  cols: number;
  rows: number;
}

// WebSocket のうち使うところ（テストは偽物を渡す）。つなげなかったときも、React Native は onclose を必ず呼ぶ
export interface TerminalSocket {
  readonly readyState: number;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  send(data: string): void;
  close(): void;
}

const OPEN = 1;

export interface TerminalLinkOptions {
  // 本体とのつながり（切れている間はつなぎに行かず、戻ったらすぐつなぐ）
  link: Pick<HostLink, "state" | "onOpen">;
  open: (size: TerminalSize) => TerminalSocket;
  // 本体にそのシェルがまだあるか（ないシェルにつなぐと、本体はつながる前に断る。理由は WebSocket からは分からない）
  exists: () => Promise<boolean>;
  onMessage: (m: TerminalServerMessage) => void;
  // 上に出す文（つながっていれば空。本体とつながっていない間も空 = 画面の接続の知らせに任せる）
  onStatus: (text: string) => void;
  timers?: Pick<Timers, "timer">;
}

export function createTerminalLink({ link, open, exists, onMessage, onStatus, timers = realTimers }: TerminalLinkOptions, size: TerminalSize) {
  let socket: TerminalSocket | null = null;
  let retryMs = RETRY_MIN_MS;
  let cancelRetry: (() => void) | null = null;
  // シェルが終わった・もうない・画面を閉じた（つなぎ直さない）
  let ended = false;

  const end = (text: string) => {
    ended = true;
    onStatus(text);
  };
  const connect = () => {
    cancelRetry?.();
    cancelRetry = null;
    if (ended || socket) return;
    if (link.state.kind !== "open") return onStatus("");
    const ws = open(size);
    socket = ws;
    let shown = false;
    ws.onopen = () => {
      // つながる前に手放した（Android の close は、つながる前だと何もしない）
      if (socket !== ws) return ws.close();
      // 本体が大きさを変えるのは、この知らせだけ（URL の大きさは読まない）。シェルの持ち主でなければ、本体が読み飛ばす
      ws.send(JSON.stringify({ type: "resize", ...size } satisfies TerminalClientMessage));
    };
    ws.onmessage = (e) => {
      if (socket !== ws) return;
      const m = JSON.parse(String(e.data)) as TerminalServerMessage;
      if (m.type === "snapshot") {
        shown = true;
        retryMs = RETRY_MIN_MS;
        onStatus("");
      }
      onMessage(m);
      if (m.type === "exit") end("シェルが終わりました");
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      socket = null;
      if (ended) return;
      onStatus("切れました。つなぎ直しています…");
      if (shown) return retryLater();
      // 一覧を読めなければ、あるかどうか分からないので、つなぎ直しを続ける
      exists().then(
        (there) => (ended || socket ? undefined : there ? retryLater() : end("このシェルは、もう本体にありません")),
        () => (ended || socket ? undefined : retryLater()),
      );
    };
  };
  const retryLater = () => {
    cancelRetry?.();
    cancelRetry = timers.timer(connect, retryMs);
    retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
  };
  const drop = () => {
    const ws = socket;
    socket = null;
    ws?.close();
  };
  onStatus("つないでいます…");
  // 本体とのつながりが戻った: 残っている WebSocket も、裏にいる間に黙って切れていることがあるので、つなぎ直す（画面の内容は届き直す）
  const offOpen = link.onOpen(() => {
    retryMs = RETRY_MIN_MS;
    drop();
    connect();
  });
  connect();
  const send = (m: TerminalClientMessage) => {
    if (socket?.readyState === OPEN) socket.send(JSON.stringify(m));
  };
  return {
    send,
    resize(next: TerminalSize) {
      size = next;
      send({ type: "resize", ...next });
    },
    stop() {
      ended = true;
      offOpen();
      cancelRetry?.();
      drop();
    },
  };
}

export type TerminalLink = ReturnType<typeof createTerminalLink>;
