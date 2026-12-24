// 開発版の画面が、開発サーバー（electron.vite.config.ts の画面）から部品を読めずに、骨組みだけで止まらないようにする。
// 画面は localhost への接続の数の上限を外していて（src/foundation/desktop/app/environment.ts の ignore-connections-limit）、約 3,000 個の部品を読むのに
// 一度に数百本つなぐ。Mac が忙しくて受け付けが遅れると、OS の受け付けの列（macOS は 128 本）からあふれた接続が切られ、部品が 1 つでも読めないと画面は描かれない。
// そこで、(1) つないだ接続を長く残して、読み込み直しのたびに数百本をつなぎ直さないようにし、(2) localhost の 2 つの番地（::1 と 127.0.0.1）の両方で待つ
// （Vite は片方にしか開かない。画面は切られるともう一方を試し、そこで誰も待っていないと、読み込みを待っていた部品がまとめて ERR_CONNECTION_REFUSED になる）。
// それでも Mac がとても忙しいと、つないだあとで切られる接続がある（ERR_CONNECTION_RESET）。受け付けの列の長さは変えられないので、(3) 描く前に部品を読めなかった画面は、自分で読み込み直す
// （つながった接続は残っているので、読み込み直すと、つなぎ直す数が減って読める）
import net from "node:net";

/** 使い終わった接続を残しておく時間（Node の既定は 5 秒。画面の側は 5 分使わなければ自分で閉じるので、それより長くする） */
const KEEP_ALIVE_MS = 10 * 60 * 1000;
/** 読み込み直すスクリプトを配る道（画面の CSP がインラインのスクリプトを止めるので、ファイルとして読ませる） */
const RELOAD_SCRIPT = "/@kickoff-dev-reload.js";

/** localhost のもう一方の番地（localhost のどちらかで待っているときだけ。ほかの番地を指定したときは null） */
export function otherLoopback(address) {
  if (address === "::1") return "127.0.0.1";
  return address === "127.0.0.1" ? "::1" : null;
}

/** もう一方の番地で受けた接続も、server に答えさせる（ほかのアプリが使っていて待てなければ、warn で知らせて 1 つの番地だけで動く） */
export function listenOnBothLoopbacks(server, warn) {
  const { address, port } = server.address();
  const host = otherLoopback(address);
  if (!host) return null;
  const second = net.createServer((socket) => server.emit("connection", socket));
  second.on("error", (e) => warn(`開発サーバーは ${host}:${port} では待てません（${e.message}）。Mac が忙しいと、画面の部品を読み込めないことがあります`));
  second.listen(port, host);
  server.once("close", () => second.close());
  return second;
}

/**
 * 画面を描く前に部品を読めなかったら、少し待って読み込み直す。1 分のうちに 3 回までで、Vite が誤りの画面を出していれば読み込み直さない
 * （書きかけの構文の誤りなど、読み込み直しても直らないもので繰り返さない）。描いたあとに読めなかった部品では読み込み直さない（書きかけを消さない）。
 * 文字にして画面へ渡すので、この関数の外の値は読めない
 */
export function reloadUntilDrawn(win) {
  const KEY = "kickoff-dev-reloads";
  const reload = () => {
    // 描くと #root の骨組み（index.html の .boot-shell）が消える
    if (!win.document.querySelector("#root > .boot-shell") || win.document.querySelector("vite-error-overlay")) return;
    const now = win.Date.now();
    const [times, last] = (win.sessionStorage.getItem(KEY) ?? "0 0").split(" ").map(Number);
    const next = now - last < 60_000 ? times + 1 : 1;
    if (next > 3) return;
    win.sessionStorage.setItem(KEY, `${next} ${now}`);
    win.location.reload();
  };
  let waiting = false;
  const failed = () => {
    if (!waiting) win.setTimeout(reload, 500);
    waiting = true;
  };
  // 入口（main.tsx）と、入口が始めに読む部品
  win.addEventListener("error", (e) => void (e.target?.tagName === "SCRIPT" && failed()), true);
  // 入口があとから読む部品（registry・App など）
  win.addEventListener("unhandledrejection", (e) => void (String(e.reason).includes("Failed to fetch dynamically imported module") && failed()));
}

/** Vite のプラグイン（開発サーバーのときだけ） */
export function devServerConnections() {
  return {
    name: "kickoff-dev-server-connections",
    apply: "serve",
    transformIndexHtml: () => [{ tag: "script", attrs: { src: RELOAD_SCRIPT }, injectTo: "head-prepend" }],
    configureServer({ httpServer, middlewares, config }) {
      middlewares.use(RELOAD_SCRIPT, (_req, res) => {
        res.setHeader("Content-Type", "text/javascript");
        res.end(`(${reloadUntilDrawn})(window);`);
      });
      if (!httpServer) return;
      httpServer.keepAliveTimeout = KEEP_ALIVE_MS;
      httpServer.once("listening", () => listenOnBothLoopbacks(httpServer, (message) => config.logger.warn(message)));
    },
  };
}
