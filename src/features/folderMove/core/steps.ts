// 引っ越しの手順を進める・逆にたどって戻す。どちらも途中で落ちてよい: どこまで済んだかは記録に書かず、実物（元と先のどちらにあるか）から決める
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import { FINDER_FILE } from "./noteTree";

/** 1 つの手順（パスはどれも絶対パス） */
export type MoveStep =
  | { op: "mkdir"; path: string }
  | { op: "rename"; from: string; to: string }
  | { op: "rmdir"; path: string }
  /** ファイルの中身を書き換える。before・after は、元の中身と新しい中身を置いた控えのファイル。hash はそれぞれの中身の指紋 */
  | { op: "rewrite"; path: string; before: string; after: string; beforeHash: string; afterHash: string; mtimeMs: number };

/** 手順が触る場所（名前を変えるものは、元の場所） */
export const placeOf = (step: MoveStep): string => (step.op === "rename" ? step.from : step.path);

/** 手順を 1 つ終えるたびに呼ぶ関数（テストが途中で落とすのに使う） */
export type StepHook = (done: number) => void;

export const hashOf = (content: Buffer | string): string => createHash("sha256").update(content).digest("hex");

const exists = (p: string): Promise<boolean> =>
  fs.lstat(p).then(
    () => true,
    (e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT" || e.code === "ENOTDIR") return false;
      throw e;
    },
  );

const fileHash = (p: string): Promise<string | null> =>
  fs.readFile(p).then(hashOf, (e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT" || e.code === "ENOTDIR") return null;
    throw e;
  });

/**
 * 書きかけを残さないよう、別の名前に写してから置き換え、更新時刻を元のままにする（「新しく更新したもの」の順と、控えに戻したときの新しさの比べ方を変えない）。
 * 権限も元のファイルに合わせる（自分だけが読めるノートを、ほかの人にも読めるようにしない）
 */
async function putFile(source: string, target: string, mtimeMs: number): Promise<void> {
  // 元の名前に足すと、長い名前のファイルでは名前の長さの上限を超える
  const temp = path.join(path.dirname(target), ".kickoff-move.tmp");
  const { mode } = await fs.stat(target);
  try {
    await fs.copyFile(source, temp);
    await fs.chmod(temp, mode & 0o777);
    // Date で渡すと、ミリ秒より細かい分が落ちる
    await fs.utimes(temp, Date.now() / 1000, mtimeMs / 1000);
    await fs.rename(temp, target);
  } catch (e) {
    await fs.rm(temp, { force: true }).catch(() => {});
    throw e;
  }
}

/** 空のフォルダを消す（Finder の覚えだけなら空とみなす）。中があれば残して false */
async function removeEmpty(dir: string): Promise<boolean> {
  const names = await fs.readdir(dir).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  if (names === null) return true;
  if (names.some((n) => n !== FINDER_FILE)) return false;
  if (names.length > 0) await fs.unlink(path.join(dir, FINDER_FILE));
  await fs.rmdir(dir);
  return true;
}

/** 済んだことが実物から分かるか（mkdir・rmdir は、済んでいても済んでいなくても同じに見えることがあるので数えない） */
async function isDone(step: MoveStep): Promise<boolean> {
  if (step.op === "rename") return !(await exists(step.from)) && (await exists(step.to));
  return step.op === "rewrite" && (await fileHash(step.path)) === step.afterHash;
}

/** 実物から分かる、いちばん後ろの済んだ手順の番号（なければ -1）。上から順にしか進めないので、それより前は全部済んでいる */
async function lastDone(steps: readonly MoveStep[]): Promise<number> {
  for (let i = steps.length - 1; i >= 0; i--) if (await isDone(steps[i])) return i;
  return -1;
}

/** 手順を続きから最後まで進める（合わないものがあれば投げる。戻すのは呼ぶ側） */
export async function runSteps(steps: readonly MoveStep[], onStep?: StepHook): Promise<void> {
  for (let i = (await lastDone(steps)) + 1; i < steps.length; i++) {
    const step = steps[i];
    if (step.op === "mkdir") await fs.mkdir(step.path).catch((e: NodeJS.ErrnoException) => { if (e.code !== "EEXIST") throw e; });
    else if (step.op === "rename") {
      // rename は行き先のファイルを黙って上書きするので、空いていることを先に確かめる
      if (await exists(step.to)) throw new Error(`同じ名前のものがあります: ${step.to}`);
      await fs.rename(step.from, step.to);
    } else if (step.op === "rmdir") {
      if (!(await removeEmpty(step.path))) throw new Error(`動かしている間に、中にファイルが増えました: ${step.path}`);
    } else {
      if ((await fileHash(step.path)) !== step.beforeHash) throw new Error(`動かしている間に、中身が変わりました: ${step.path}`);
      await putFile(step.after, step.path, step.mtimeMs);
    }
    onStep?.(i + 1);
  }
}

/** 手順を逆にたどって元に戻す。戻せない手順があっても残りは戻し、その理由を返す（1 つのために全部を中途半端にしない） */
export async function undoSteps(steps: readonly MoveStep[], onStep?: StepHook): Promise<string[]> {
  const problems: string[] = [];
  const last = await lastDone(steps);
  for (let i = steps.length - 1; i >= 0; i--) {
    try {
      const problem = await undoStep(steps[i], i <= last);
      if (problem) problems.push(problem);
    } catch (e) {
      problems.push(errorMessage(e));
    }
    onStep?.(steps.length - i);
  }
  return problems;
}

/** 手順 1 つを戻す（done は、実物から見て済んでいたか。済んでいないものは触らない）。戻せなければその理由 */
async function undoStep(step: MoveStep, done: boolean): Promise<string | null> {
  if (step.op === "mkdir") {
    // 作ったあとに利用者が中へ入れたものは消さない
    await removeEmpty(step.path);
    return null;
  }
  if (step.op === "rmdir") {
    if (await exists(path.dirname(step.path))) await fs.mkdir(step.path).catch((e: NodeJS.ErrnoException) => { if (e.code !== "EEXIST") throw e; });
    return null;
  }
  if (!done) return null;
  if (step.op === "rename") {
    const [from, to] = [await exists(step.from), await exists(step.to)];
    if (from && !to) return null;
    if (from || !to) return `元の場所に戻せませんでした: ${step.to}`;
    await fs.rename(step.to, step.from);
    return null;
  }
  const now = await fileHash(step.path);
  if (now === step.beforeHash) return null;
  if (now !== step.afterHash) return `中身が変わっていたので、元に戻しませんでした: ${step.path}`;
  await putFile(step.before, step.path, step.mtimeMs);
  return null;
}
