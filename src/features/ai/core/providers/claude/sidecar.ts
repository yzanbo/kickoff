// Claude Code が会話記録と同じ名前のフォルダに置くもの（長すぎるツールの結果 tool-results/ と、サブエージェントの記録 subagents/）を、
// 会話を新しい ID に写すときに一緒に写す。会話には、長い結果の代わりに「続きはこのファイルにある」とフォルダの場所が書かれているので、
// 場所も新しい ID に書き換える（書き換えないと、古いフォルダを片付けたあと、続きを開けない）
import { constants, createReadStream, createWriteStream } from "node:fs";
import { cp, readdir, rename, rm, stat, utimes } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";

/** 会話記録と同じ名前のフォルダ */
export const sidecarOf = (sessionPath: string): string => sessionPath.replace(/\.jsonl$/, "");

/** 会話に書かれる、長い結果の場所のうち ID で決まる部分 */
const toolResultsOf = (sessionId: string): string => `/${sessionId}/tool-results/`;

/**
 * 長い結果の場所を Claude Code が書く行か: ツールの結果・圧縮の要約（圧縮のあと AI が読むのはここから）・添付（読んだファイルの案内など）。
 * 利用者の発言は話した中身なので変えない。AI の考えと返答は、署名と合わなくなるので変えない
 */
function isPlaceLine(line: string): boolean {
  try {
    const entry = JSON.parse(line) as { type?: unknown; isCompactSummary?: unknown; message?: { content?: unknown } };
    if (entry.type === "attachment") return true;
    if (entry.type !== "user") return false;
    const content = entry.message?.content;
    return entry.isCompactSummary === true || (Array.isArray(content) && content.some((c: { type?: unknown } | null) => c?.type === "tool_result"));
  } catch {
    return false;
  }
}

/** Claude Code が書いた、長い結果の場所を新しい ID に書き換える（ほかの行はそのまま） */
export function relinkToolResults(line: string, fromId: string, toId: string): string {
  const from = toolResultsOf(fromId);
  return line.includes(from) && isPlaceLine(line) ? line.replaceAll(from, toolResultsOf(toId)) : line;
}

/** ファイルを 1 行ずつ読む（改行の 0x0a だけで分ける。node:readline は、JSON の文字列の中にそのまま書ける U+2028・U+2029 でも分けて、行を壊す） */
async function* linesOf(path: string, range: { start?: number; end?: number }): AsyncGenerator<string> {
  let rest: Buffer[] = [];
  for await (const chunk of createReadStream(path, range) as AsyncIterable<Buffer>) {
    let from = 0;
    for (let at = chunk.indexOf(0x0a); at !== -1; at = chunk.indexOf(0x0a, from)) {
      yield Buffer.concat([...rest, chunk.subarray(from, at)]).toString("utf8");
      rest = [];
      from = at + 1;
    }
    if (from < chunk.length) rest.push(chunk.subarray(from));
  }
  if (rest.length > 0) yield Buffer.concat(rest).toString("utf8");
}

/** ファイルを 1 行ずつ読み、変えた行を流して書く（null の行は書かない。全部をメモリに持たない。書けない・書く先がもうあるなら投げる） */
export async function rewriteLines(from: string, to: string, change: (line: string) => string | null, range: { start?: number; end?: number } = {}): Promise<void> {
  const changed = async function* () {
    for await (const line of linesOf(from, range)) {
      const next = line ? change(line) : null;
      if (next !== null) yield `${next}\n`;
    }
  };
  // 書く側の失敗（ディスクがいっぱいなど）も pipeline が受けて投げる（受け手のない error は、コアのプロセスごと落とす）
  await pipeline(changed, createWriteStream(to, { flags: "wx", mode: 0o600 }));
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
