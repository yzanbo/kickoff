// Claude Code が会話記録と同じ名前のフォルダに置くもの（長すぎるツールの結果 tool-results/ と、サブエージェントの記録 subagents/）を、
// 会話を新しい ID に写すときに一緒に写す。会話には、長い結果の代わりに「続きはこのファイルにある」とフォルダの場所が書かれているので、
// 場所も新しい ID に書き換える（書き換えないと、古いフォルダを片付けたあと、続きを開けない）
import { once } from "node:events";
import { constants, createReadStream, createWriteStream } from "node:fs";
import { cp, readdir, rename, rm, stat, utimes } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";

/** 会話記録と同じ名前のフォルダ */
export const sidecarOf = (sessionPath: string): string => sessionPath.replace(/\.jsonl$/, "");

/** 会話に書かれる、長い結果の場所のうち ID で決まる部分 */
const toolResultsOf = (sessionId: string): string => `/${sessionId}/tool-results/`;

/** ツールの結果を持つ行か（利用者の発言・AI の返答に同じ場所が書いてあっても、話した中身なので変えない） */
function isToolResultLine(line: string): boolean {
  try {
    const entry = JSON.parse(line) as { type?: unknown; message?: { content?: unknown } };
    const content = entry.message?.content;
    return entry.type === "user" && Array.isArray(content) && content.some((c: { type?: unknown } | null) => c?.type === "tool_result");
  } catch {
    return false;
  }
}

/** ツールの結果の行に書かれた、長い結果の場所を新しい ID に書き換える（ほかの行はそのまま） */
export function relinkToolResults(line: string, fromId: string, toId: string): string {
  const from = toolResultsOf(fromId);
  return line.includes(from) && isToolResultLine(line) ? line.replaceAll(from, toolResultsOf(toId)) : line;
}

/** ファイルを 1 行ずつ読み、変えた行を流して書く（null の行は書かない。全部をメモリに持たない。書く先がもうあれば投げる） */
export async function rewriteLines(from: string, to: string, change: (line: string) => string | null, range: { start?: number; end?: number } = {}): Promise<void> {
  const out = createWriteStream(to, { flags: "wx", mode: 0o600 });
  try {
    for await (const line of createInterface({ input: createReadStream(from, range), crlfDelay: Infinity })) {
      const changed = line ? change(line) : null;
      if (changed !== null && !out.write(`${changed}\n`)) await once(out, "drain");
    }
  } finally {
    await new Promise<void>((resolve, reject) => out.end((e?: Error | null) => (e ? reject(e) : resolve())));
  }
}

/** ファイルにその文字が出てくるか（サブエージェントの記録は合わせて 1GB 近いことがあるので、書き換えが要るものだけを選ぶために塊のまま探す） */
async function fileIncludes(path: string, text: string): Promise<boolean> {
  const needle = Buffer.from(text);
  let rest = Buffer.alloc(0);
  for await (const chunk of createReadStream(path, { highWaterMark: 4 << 20 }) as AsyncIterable<Buffer>) {
    const data = Buffer.concat([rest, chunk]);
    if (data.includes(needle)) return true;
    // 塊の境目にかかった分を、次の塊とつなげて探す
    rest = data.subarray(Math.max(0, data.length - needle.length + 1));
  }
  return false;
}

/** フォルダの中（入れ子も）のサブエージェントの記録 */
async function subagentLogs(dir: string): Promise<string[]> {
  const entries = await readdir(join(dir, "subagents"), { recursive: true, withFileTypes: true }).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return [];
    throw e;
  });
  return entries.flatMap((e) => (e.isFile() && e.name.endsWith(".jsonl") ? [join(e.parentPath, e.name)] : []));
}

/**
 * 会話記録と同じ名前のフォルダを、新しい会話のものとして写す（なければ何もしない）。元のフォルダは残す（元の会話を写した子チャットが指していることがある）。
 * 同じディスクなら中身を共有して写すので、容量も時間もほとんど増えない。サブエージェントの記録に書かれた場所も書き換える。失敗したら投げる（片付けは呼ぶ側）
 */
export async function copySidecar(oldPath: string, oldId: string, newPath: string, newId: string): Promise<void> {
  const from = sidecarOf(oldPath);
  const isDir = await stat(from).then(
    (s) => s.isDirectory(),
    (e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return false;
      throw e;
    },
  );
  if (!isDir) return;
  const to = sidecarOf(newPath);
  await cp(from, to, { recursive: true, mode: constants.COPYFILE_FICLONE, errorOnExist: true, force: false, preserveTimestamps: true, verbatimSymlinks: true });
  for (const log of await subagentLogs(to)) {
    if (!(await fileIncludes(log, toolResultsOf(oldId)))) continue;
    const writing = `${log}.kickoff-tmp`;
    const { atime, mtime } = await stat(log);
    await rewriteLines(log, writing, (line) => relinkToolResults(line, oldId, newId));
    await utimes(writing, atime, mtime);
    await rename(writing, log);
  }
}

/** 会話記録と、同じ名前のフォルダを消す（写している途中で失敗した書きかけ・一時のセッション） */
export async function removeSession(path: string): Promise<void> {
  await rm(path, { force: true });
  await rm(sidecarOf(path), { recursive: true, force: true });
}
