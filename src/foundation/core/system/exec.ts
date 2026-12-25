// 外部のコマンド: 実行・失敗の文・聞かれても待たない環境変数・実行ファイルの探し方（各所で同じ形を書かない）
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { errorMessage } from "@shared/foundation/errors";

/** 外部のコマンドを実行して標準出力・標準エラーを返す（Promise 版の execFile。コアは失敗の文をそろえる runCommand を使う） */
export const execFileAsync = promisify(execFile);

/** 例外に付いている標準エラー（前後の空白を除く。なければ空） */
export function stderrOf(e: unknown): string {
  const stderr = (e as { stderr?: unknown } | null)?.stderr;
  return typeof stderr === "string" ? stderr.trim() : "";
}

/** 外部コマンドの失敗。文はコマンドの説明（標準エラー）で、なければ元の例外の文（見つからない・時間切れなど） */
export class CommandError extends Error {
  /** 終了コード（数）、または起動できなかった理由（"ENOENT" など） */
  readonly code: number | string | null;
  readonly stderr: string;
  /** 失敗するまでに出した標準出力（gh api は一部だけ答えたときも終了コード 1 で、答えの本文を出す。なければ空） */
  readonly stdout: string;
  /** timeout を過ぎて止めた（execFile が止めると killed が付く。AbortSignal で止めたときは付かない） */
  readonly timedOut: boolean;

  constructor(cause: unknown) {
    const stderr = stderrOf(cause);
    super(stderr || errorMessage(cause), { cause });
    const { code, stdout, killed } = (cause ?? {}) as { code?: unknown; stdout?: unknown; killed?: unknown };
    this.code = typeof code === "number" || typeof code === "string" ? code : null;
    this.stderr = stderr;
    this.stdout = typeof stdout === "string" ? stdout : "";
    this.timedOut = killed === true;
  }
}

/** 失敗の文（コマンドの失敗なら標準エラー、なければその文） */
export function commandMessage(e: unknown): string {
  return e instanceof CommandError ? e.stderr || e.message : errorMessage(e);
}

interface RunOptions {
  signal?: AbortSignal;
  cwd?: string;
  timeout?: number;
  env?: NodeJS.ProcessEnv;
  /** 標準出力の上限（既定 20MB） */
  maxBuffer?: number;
  /** 失敗にしない終了コード（git diff --no-index は差があると 1 で終わる） */
  okCodes?: number[];
  /** 標準入力に書いて閉じる文（--stdin で受けるコマンド。省けば何も書かない） */
  input?: string;
  /** 標準出力の読み方（既定 utf8。latin1 = 1 バイトを 1 文字に） */
  encoding?: "utf8" | "latin1";
}

/** ログインシェルの PATH の読み直し（コアのプロセスが起動のときに渡す。外部コマンドを起こす前に待つ。単体のコア・テストでは待たない） */
let shellPathReady: Promise<void> = Promise.resolve();

/** PATH の読み直しを待たせる（platform の startShellPath の ready。読み終わるか打ち切ったら解ける） */
export function waitForShellPath(ready: Promise<void>): void {
  shellPathReady = ready;
}

/** 外部コマンドを起こす前に、PATH の読み直しを待つ（読み終えていればすぐ） */
export const shellPathSettled = (): Promise<void> => shellPathReady;

/** コマンドを実行して標準出力を返す。失敗したら CommandError（標準エラーを文にする） */
export async function runCommand(file: string, args: string[], { okCodes = [], maxBuffer = 20 * 1024 * 1024, input, encoding = "utf8", ...opts }: RunOptions = {}): Promise<string> {
  await shellPathReady;
  try {
    const running = execFileAsync(file, args, { ...opts, maxBuffer, encoding });
    // 読まずに終わったコマンドへの書き込みの失敗（EPIPE）は、終わり方（終了コード）で分かるので落とさない
    if (input !== undefined) running.child.stdin?.on("error", () => {}).end(input);
    const { stdout } = await running;
    return stdout;
  } catch (e) {
    const err = e as { code?: unknown; stdout?: unknown };
    if (typeof err.code === "number" && okCodes.includes(err.code) && typeof err.stdout === "string") return err.stdout;
    throw new CommandError(e);
  }
}

/** パスワード・認証などを聞かれても答えられないので、待たずに失敗させる環境（git と gh。gh は中で git も呼ぶ） */
export function nonInteractiveEnv(): NodeJS.ProcessEnv {
  return { ...process.env, GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" };
}

/** PATH に加えて探す場所（Finder から起動してログインシェルの PATH を取り込めなかったときの補い。Homebrew と ~/.local/bin） */
export const FALLBACK_BIN_DIRS = ["/opt/homebrew/bin", "/usr/local/bin", path.join(os.homedir(), ".local", "bin")];

/** 実行できるファイルを探すフォルダ（PATH の順 → 補いの場所。重なりは除く） */
export const searchDirs = (pathEnv = process.env.PATH ?? "") => [...new Set([...pathEnv.split(":").filter(Boolean), ...FALLBACK_BIN_DIRS])];

/** 実行できるファイルか（リンクは先をたどる） */
function isExecutable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** names のどれかを dirs の順に探す（names の前のものを先に。見つからなければ null） */
export function findExecutable(names: string[], dirs: string[] = searchDirs(), exists: (file: string) => boolean = isExecutable): string | null {
  for (const name of names) {
    for (const dir of dirs) {
      const file = path.join(dir, name);
      if (exists(file)) return file;
    }
  }
  return null;
}
