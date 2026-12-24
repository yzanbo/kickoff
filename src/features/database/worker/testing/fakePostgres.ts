// PostgreSQL の偽物（つなぐ所までと、届いた文を覚えるだけ。文には finish で失敗を返すまで答えない）。つないでいる途中・止める接続の失敗など、
// 本物のサーバーでは時間を決められない場面を確かめる
import net, { type AddressInfo } from "node:net";
import { onTestFinished } from "vitest";
import type { DbTarget } from "@shared/database/workerProtocol";

/** 1 文字の種類と中身から、サーバーの返事を組む */
function reply(type: string, body: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeInt32BE(body.length + 4);
  return Buffer.concat([Buffer.from(type), length, body]);
}

/** 次の文を受けられる（I = トランザクションの外・T = 途中） */
const ready = (status: "I" | "T") => reply("Z", Buffer.from(status));

/** つなぎ終えた返事: 認証できた・止めるときの番号（pid 7） */
const CONNECTED = Buffer.concat([reply("R", Buffer.alloc(4)), reply("K", Buffer.from([0, 0, 0, 7, 0, 0, 0, 0]))]);

/** 文が失敗で終わった返事 */
const FAILED = reply("E", Buffer.from("SERROR\0C57014\0M止めた文\0\0"));

/** 文が済んだ返事（tag は DB が答えるコマンドの名前）。カーソルの文（Parse で届く）は、行のない文として読み始めから答える */
const completed = (tag: string, simple: boolean) =>
  Buffer.concat([...(simple ? [] : ["1", "2", "n"].map((type) => reply(type, Buffer.alloc(0)))), reply("C", Buffer.from(`${tag}\0`))]);

/** 届いた文（Query = simple・Parse）と、区切り（Sync）が届いたかを取り出す（残りは次に届く分とつなぐ） */
function takeMessages(data: Buffer): { statements: { sql: string; simple: boolean }[]; synced: boolean; rest: Buffer } {
  const statements: { sql: string; simple: boolean }[] = [];
  let synced = false;
  let at = 0;
  while (data.length - at >= 5) {
    const end = at + 1 + data.readInt32BE(at + 1);
    if (end > data.length) break;
    const type = String.fromCharCode(data[at]!);
    const texts = data.subarray(at + 5, end).toString("utf8").split("\0");
    // Parse は文の名前が先に来る
    if (type === "Q") statements.push({ sql: texts[0]!, simple: true });
    if (type === "P") statements.push({ sql: texts[1]!, simple: false });
    if (type === "S" || type === "Q") synced = true;
    at = end;
  }
  return { statements, synced, rest: data.subarray(at) };
}

/** 127.0.0.1 で待ち受ける。hold なら、release を呼ぶまで、つなぎ終えた返事をしない。status は、いつもトランザクションの途中と返すか */
export async function fakePostgres({ hold = false, status = "I" as "I" | "T" } = {}) {
  const idle = ready(status);
  const connected = Buffer.concat([CONNECTED, idle]);
  /** 届いた文（すべての接続の分） */
  const statements: string[] = [];
  const sockets = new Set<net.Socket>();
  const held: net.Socket[] = [];
  /** 答えを待っている文の接続（届いた順）。synced は、区切りが届いていて、答えたら次の文を受けられると返すか */
  const running: { socket: net.Socket; simple: boolean; synced: boolean }[] = [];
  /** 次の区切りで失敗を返す接続（自動のコミットが失敗する場面） */
  const failingSync = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    let started = false;
    let rest: Buffer = Buffer.alloc(0);
    socket.on("data", (data: Buffer) => {
      if (!started) {
        started = true;
        if (hold) held.push(socket);
        else socket.write(connected);
        return;
      }
      const taken = takeMessages(Buffer.concat([rest, data]));
      rest = taken.rest;
      statements.push(...taken.statements.map((s) => s.sql));
      running.push(...taken.statements.map(({ simple }) => ({ socket, simple, synced: false })));
      if (!taken.synced) return;
      const waiting = running.find((q) => q.socket === socket);
      if (waiting) waiting.synced = true;
      else if (failingSync.delete(socket)) socket.write(Buffer.concat([FAILED, ready("I")]));
      else socket.write(idle);
    });
  });
  const listen = (port: number) => new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  await listen(0);
  const { port } = server.address() as AddressInfo;
  const hangUp = () => {
    for (const s of sockets) s.destroy();
  };
  onTestFinished(() => {
    hangUp();
    server.close();
  });
  const target: DbTarget = { engine: "postgres", host: "127.0.0.1", port, database: "d", username: "u", password: null, file: null, ssl: null, read_only: false };
  return {
    target,
    statements,
    /** つなぎに来て、返事を待っている接続の数 */
    waiting: () => held.length,
    release: () => {
      for (const s of held.splice(0)) s.write(connected);
    },
    /** 答えを待っている、いちばん古い文を終わらせる（失敗を返す） */
    finish: () => {
      const { socket, synced } = running.shift()!;
      socket.write(synced ? Buffer.concat([FAILED, idle]) : FAILED);
    },
    /** いちばん古い文に失敗だけを返す。戻り値を呼ぶと、トランザクションの外で次の文を受けられると返す（本物も 2 回に分けて送る） */
    failFirst: () => {
      const { socket } = running.shift()!;
      socket.write(FAILED);
      return () => void socket.write(ready("I"));
    },
    /** 答えを待っている、いちばん古い文を済ませる（tag は DB が答えるコマンドの名前。failSync は、済んだあとの自動のコミットを失敗にするか） */
    complete: (tag: string, { failSync = false } = {}) => {
      const { socket, simple, synced } = running.shift()!;
      if (failSync) failingSync.add(socket);
      socket.write(synced ? Buffer.concat([completed(tag, simple), ready("I")]) : completed(tag, simple));
    },
    /** 新しい接続を断る（つながっている接続はそのまま） */
    refuse: () => void server.close(),
    /** また受ける */
    accept: () => listen(port),
    /** つながっている接続の数 */
    connections: () => sockets.size,
    /** つながっている接続をすべて切る */
    hangUp,
  };
}
