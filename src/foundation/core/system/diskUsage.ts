// フォルダの使用量と「消すと空く量」を測る。補助コマンド kickoff-diskusage（native/）に 1 つずつ渡し、コアは答えを待つだけにする。
// 補助コマンドがない（作れなかったビルド・Swift のない Mac の開発版）・2 回落ちたときは du に替え、空く量は分からないとする
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { runCommand } from "./exec";
import { isInside, realPathLoose } from "./paths";
import { lineSplitter } from "./stream";

export interface DiskUsage {
  /** 使用量（複製で中身を共有している分も数える。du・Finder と同じ見え方） */
  bytes: number;
  /** 消すと空く量（ほかのファイルと共有していない分。測れなければ null） */
  freeable: number | null;
  /** 読めなかったファイル・フォルダの数 */
  errors: number;
}

export interface DiskMeter {
  /** root の中を測る（exclude の中は除く。ファイルでもよい。ないものは 0）。頼んだ順に 1 つずつ */
  measure(root: string, exclude?: readonly string[]): Promise<DiskUsage>;
  /** 打ち切って、補助コマンドが終わるのを待つ（待っている測りは失敗になる） */
  stop(): Promise<void>;
}

interface Job {
  root: string;
  exclude: string[];
  resolve(usage: DiskUsage): void;
  reject(e: unknown): void;
}

const NOTHING: DiskUsage = { bytes: 0, freeable: 0, errors: 0 };
/** 補助コマンドが落ちてもこの回数までは起こし直す */
const MAX_CRASHES = 1;

export function createDiskMeter({ helper }: { helper: string | null }): DiskMeter {
  const waiting: Job[] = [];
  const stopping = new AbortController();
  let crashes = 0;
  let draining: Promise<void> | null = null;
  let session: HelperSession | null = null;

  const usable = () => helper !== null && crashes <= MAX_CRASHES && fs.existsSync(helper);
  const one = async ({ root, exclude }: Job): Promise<DiskUsage> => {
    while (usable()) {
      session ??= openHelper(helper!);
      try {
        return await session.ask(root, exclude);
      } catch (e) {
        session = null;
        if (stopping.signal.aborted) throw e;
        crashes++;
      }
    }
    return await measureByDu(root, exclude, stopping.signal);
  };
  const drain = async () => {
    for (let job = waiting.shift(); job; job = waiting.shift()) {
      if (stopping.signal.aborted) job.reject(new Error("測るのをやめました"));
      else await one(job).then(job.resolve, job.reject);
    }
    // 続けて測るものがなければ終わらせる（次に測るまで、使わないプロセスを残さない）
    const open = session;
    session = null;
    await open?.end();
  };

  const pump = () => {
    draining ??= drain().finally(() => {
      draining = null;
      if (waiting.length > 0) pump();
    });
  };

  return {
    measure: (root, exclude = []) =>
      new Promise((resolve, reject) => {
        const real = realPathLoose(root);
        // 補助コマンドは文字の並びで比べるので、除くものも実体のパスにそろえる
        const inside = exclude.map(realPathLoose).filter((p) => isInside(real, p));
        if (inside.includes(real)) return resolve(NOTHING);
        waiting.push({ root: real, exclude: inside, resolve, reject });
        pump();
      }),
    async stop() {
      stopping.abort();
      session?.kill();
      await draining;
    },
  };
}

interface HelperSession {
  /** 1 つ測る（答えの前に終わったら失敗） */
  ask(root: string, exclude: string[]): Promise<DiskUsage>;
  end(): Promise<void>;
  kill(): void;
}

function openHelper(file: string): HelperSession {
  const child: ChildProcess = spawn(file, [], { stdio: ["pipe", "pipe", "ignore"] });
  let pending: { resolve(usage: DiskUsage): void; reject(e: Error): void } | null = null;
  const settle = (fn: (p: NonNullable<typeof pending>) => void) => {
    const p = pending;
    pending = null;
    if (p) fn(p);
  };
  const lines = lineSplitter((line) => {
    // 空く量を測れないディスク（APFS でない外付けなど）では、freeable が書かれない
    const { bytes, freeable = null, errors } = JSON.parse(line) as Omit<DiskUsage, "freeable"> & { freeable?: number };
    settle((p) => p.resolve({ bytes, freeable, errors }));
  });
  child.stdout?.setEncoding("utf8").on("data", (chunk: string) => lines.push(chunk));
  // 終わったあとの書き込みの失敗（EPIPE）は、下の close で分かる
  child.stdin?.on("error", () => {});
  const closed = new Promise<void>((resolve) => {
    const finish = () => {
      settle((p) => p.reject(new Error("使用量を測る補助コマンドが途中で終わりました")));
      resolve();
    };
    child.once("error", finish);
    child.once("close", finish);
  });
  return {
    ask: (root, exclude) =>
      new Promise((resolve, reject) => {
        if (child.exitCode !== null || child.signalCode !== null) return reject(new Error("使用量を測る補助コマンドが終わっています"));
        pending = { resolve, reject };
        child.stdin?.write(`${JSON.stringify({ id: "", root, exclude })}\n`);
      }),
    end: () => {
      child.stdin?.end();
      return closed;
    },
    kill: () => void child.kill("SIGKILL"),
  };
}

/** du で測る（空く量は分からない）。読めないものがあると終了コード 1 で、読めた分の合計を出す */
async function measureByDu(root: string, exclude: readonly string[], signal: AbortSignal): Promise<DiskUsage> {
  const sizeOf = async (target: string) => {
    if (!fs.lstatSync(target, { throwIfNoEntry: false })) return { bytes: 0, errors: 0 };
    let errors = 0;
    const out = await runCommand("/usr/bin/du", ["-skx", target], { signal }).catch((e: { code?: unknown; stdout?: unknown }) => {
      if (e.code !== 1 || typeof e.stdout !== "string") throw e;
      errors = 1;
      return e.stdout;
    });
    return { bytes: (Number.parseInt(out, 10) || 0) * 1024, errors };
  };
  const all = await sizeOf(root);
  // 除くものどうしが入れ子なら、外側だけを引く
  for (const inner of exclude.filter((p) => !exclude.some((q) => q !== p && isInside(q, p)))) all.bytes -= (await sizeOf(inner)).bytes;
  return { bytes: Math.max(0, all.bytes), freeable: null, errors: all.errors };
}

/** ない・読めない（権限のないフォルダの中など）なら null */
function statOf(target: string): fs.Stats | null {
  try {
    return fs.statSync(target, { throwIfNoEntry: false }) ?? null;
  } catch {
    return null;
  }
}

/** その場所のあるディスクの番号（ない・読めない場所は、たどれる親で見る） */
function deviceOf(target: string): number {
  for (let current = path.resolve(target); ; current = path.dirname(current)) {
    const stat = statOf(current);
    if (stat) return stat.dev;
    if (path.dirname(current) === current) throw new Error(`ディスクを調べられません: ${target}`);
  }
}

/** target が base と違うディスクにあれば、そのディスクの名前（同じなら null）。外れているディスクも、置き場（/Volumes/<名前>）から名前で返す */
export function diskNameFrom(base: string, target: string): string | null {
  const [, volumes, name] = realPathLoose(target).split(path.sep);
  if (deviceOf(target) === deviceOf(base)) return null;
  return volumes === "Volumes" && name ? name : "別のディスク";
}
