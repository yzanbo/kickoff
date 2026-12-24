// 開発版の画面が、開発サーバー（electron.vite.config.ts の画面）から部品を読めずに、骨組みだけで止まらないようにする。
// 画面は localhost への接続の数の上限を外していて（src/foundation/desktop/app/environment.ts の ignore-connections-limit）、約 3,000 個の部品を読むのに
// 一度に数百本つなぐ。Mac が忙しくて受け付けが遅れると、OS の受け付けの列（macOS は 128 本）からあふれた接続が切られ、部品が 1 つでも読めないと画面は描かれない。
// そこで、(1) つないだ接続を長く残して、読み込み直しのたびに数百本をつなぎ直さないようにし、(2) localhost の 2 つの番地（::1 と 127.0.0.1）の両方で待つ
// （Vite は片方にしか開かない。画面は切られるともう一方を試し、そこで誰も待っていないと、読み込みを待っていた部品がまとめて ERR_CONNECTION_REFUSED になる）
import net from "node:net";

/** 使い終わった接続を残しておく時間（Node の既定は 5 秒。画面の側は 5 分使わなければ自分で閉じるので、それより長くする） */
const KEEP_ALIVE_MS = 10 * 60 * 1000;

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

/** Vite のプラグイン（開発サーバーのときだけ） */
export function devServerConnections() {
  return {
    name: "kickoff-dev-server-connections",
    apply: "serve",
    configureServer({ httpServer, config }) {
      if (!httpServer) return;
      httpServer.keepAliveTimeout = KEEP_ALIVE_MS;
      httpServer.once("listening", () => listenOnBothLoopbacks(httpServer, (message) => config.logger.warn(message)));
    },
  };
}
