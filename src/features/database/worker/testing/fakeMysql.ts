// MySQL の偽物（mysql2 のサーバーの側。つなぐ所までと、BEGIN に「途中」と答えるだけ。ほかの文には答えない）。
// 本物の KILL では失敗の答えが先に届くので、答えのないまま切れる場面（サーバーが落ちた・網が切れた）を確かめる
import type { AddressInfo, Server, Socket } from "node:net";
import mysql, { type Connection } from "mysql2";
import { onTestFinished } from "vitest";
import type { DbTarget } from "@shared/database/workerProtocol";

/** サーバーの側の接続のうち、mysql2 の型にないもの */
interface ServerSide {
  stream: Socket;
  serverHandshake(args: object): void;
  writeOk(args: { affectedRows: number; serverStatus: number }): void;
  /** やりとりの番号を振り直す（文ごとに 0 から。mysql2 のサーバーの側は自分では振り直さない） */
  _resetSequenceId(): void;
  on(event: "query", listener: (sql: string) => void): void;
  on(event: "error", listener: () => void): void;
}

/** サーバーの様子の印（SERVER_STATUS_IN_TRANS・SERVER_STATUS_AUTOCOMMIT） */
const IN_TRANS = 1;
const AUTOCOMMIT = 2;
/** できることの印（圧縮 0x20 と TLS 0x800 は使わない） */
const CAPABILITIES = 0xffffff & ~0x20 & ~0x800;

export async function fakeMysql() {
  /** 届いた文（すべての接続の分） */
  const statements: string[] = [];
  const sockets = new Set<Socket>();
  const server = mysql.createServer((raw: Connection) => {
    const conn = raw as unknown as ServerSide;
    sockets.add(conn.stream);
    conn.on("error", () => {});
    const authCallback = (_user: unknown, accept: () => void) => {
      accept();
      conn._resetSequenceId();
    };
    conn.serverHandshake({ protocolVersion: 10, serverVersion: "8.4.0", connectionId: 7, statusFlags: AUTOCOMMIT, characterSet: 45, capabilityFlags: CAPABILITIES, authCallback });
    conn.on("query", (sql) => {
      statements.push(sql);
      if (sql !== "begin") return;
      conn.writeOk({ affectedRows: 0, serverStatus: IN_TRANS | AUTOCOMMIT });
      conn._resetSequenceId();
    });
  });
  const listener = (server as unknown as { _server: Server })._server;
  await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve));
  const { port } = listener.address() as AddressInfo;
  const reset = () => {
    for (const s of sockets) s.resetAndDestroy();
    sockets.clear();
  };
  onTestFinished(() => {
    reset();
    listener.close();
  });
  const target: DbTarget = { engine: "mysql", host: "127.0.0.1", port, database: "d", username: "u", password: null, file: null, ssl: null, read_only: false };
  return {
    target,
    statements,
    /** つながっている接続を、答えを返さずにすべて切る（RST） */
    reset,
  };
}
