// 録音のノートへの後からの書き込みの操作（話者の差し込み・遅れて届いた文・行の置き換え）。どれも繰り返して当てても同じになる形にする:
// コアがファイルに当てたものを、開いている編集・閉じている間の書きかけ・⌘S と重なった保存にも、もう一度当てるため（二重にならない）。
// 利用者が直した行は、見分けの鍵（時刻のリンク）と、置き換えなら元の文が合うときだけ触る（直した文を上書きしない）
import { parseTimedLine, RESTARTED_PREFIX, TRANSCRIPT_HEADING, UNTRANSCRIBED_PREFIX } from "./transcript";

export type MeetingNoteOp =
  /** 録音のノートを作った（当てても何もしない。作った直後の指紋を残し、その指紋から先の操作を選ぶため） */
  | { kind: "created" }
  /** 文字起こしの所の最後の時刻付きの行のすぐ後に足す（同じ鍵の行・同じ文の行がもうあれば足さない）。segment は録音の区切りの番号 */
  | { kind: "append"; segment: number; lines: string[] }
  /** 鍵の行の話者を speaker にする（previous は前に付けた話者。その「名前: 」を置き換える。null なら前に付ける） */
  | { kind: "speaker"; entries: { key: string; speaker: string; previous: string | null }[] }
  /** audio の音声の行で「from: 」で始まるものを「to: 」にする（話者の名前を付ける・変える） */
  | { kind: "rename"; audio: string[]; from: string; to: string }
  /** expect の行が続けて元のままあるときだけ、lines に置き換える（話者の替わり目で行を分ける・起こせなかった区切りを起こし直す） */
  | { kind: "replace"; expect: string[]; lines: string[] };

/** 文字起こしの見出しの行の番号（なければ -1） */
const transcriptHeadingIndex = (lines: string[]) => lines.findIndex((l) => l.trim() === TRANSCRIPT_HEADING);

/** 足す所（文字起こしの所の最後の時刻付きの行・起こせなかった行・録り直した行の次。まだなければ見出しの下の空行の次）。見出しがなければ末尾に見出しを足す */
function appendPoint(lines: string[]): { lines: string[]; at: number } {
  const heading = transcriptHeadingIndex(lines);
  if (heading < 0) {
    const out = [...lines];
    while (out.length > 0 && out.at(-1) === "") out.pop();
    out.push("", TRANSCRIPT_HEADING, "");
    return { lines: out, at: out.length };
  }
  let at = heading + 1;
  if (lines[at] === "") at++;
  for (let i = heading + 1; i < lines.length; i++) {
    // 次の見出し（同じかより上の）で文字起こしの所が終わる
    if (/^#{1,2} /.test(lines[i])) break;
    if (parseTimedLine(lines[i]) || lines[i].startsWith(UNTRANSCRIBED_PREFIX) || lines[i].startsWith(RESTARTED_PREFIX)) at = i + 1;
  }
  return { lines, at };
}

function applyAppend(text: string, add: string[]): string {
  const lines = text.split("\n");
  const keys = new Set<string>();
  const plain = new Set<string>();
  for (const l of lines) {
    const p = parseTimedLine(l);
    if (p) keys.add(p.key);
    else plain.add(l.trim());
  }
  const missing = add.filter((l) => {
    const p = parseTimedLine(l);
    return p ? !keys.has(p.key) : !plain.has(l.trim());
  });
  if (missing.length === 0) return text;
  const point = appendPoint(lines);
  const out = [...point.lines];
  out.splice(point.at, 0, ...missing);
  return out.join("\n");
}

/** 行ごとに時刻のリンクの後ろを書き換える（fn が null を返した行はそのまま） */
function mapTimed(text: string, fn: (key: string, audio: string, rest: string) => string | null): string {
  let changed = false;
  const out = text.split("\n").map((line) => {
    const p = parseTimedLine(line);
    if (!p) return line;
    const rest = fn(p.key, p.audio, p.rest);
    if (rest === null || rest === p.rest) return line;
    changed = true;
    return `${line.slice(0, line.length - p.rest.length).replace(/ ?$/, " ")}${rest}`;
  });
  return changed ? out.join("\n") : text;
}

function applySpeaker(text: string, entries: { key: string; speaker: string; previous: string | null }[]): string {
  const byKey = new Map(entries.map((e) => [e.key, e]));
  return mapTimed(text, (key, _audio, rest) => {
    const e = byKey.get(key);
    if (!e || rest.startsWith(`${e.speaker}: `)) return null;
    if (e.previous !== null) return rest.startsWith(`${e.previous}: `) ? `${e.speaker}: ${rest.slice(e.previous.length + 2)}` : null;
    return `${e.speaker}: ${rest}`;
  });
}

function applyRename(text: string, audio: string[], from: string, to: string): string {
  if (from === to) return text;
  const files = new Set(audio);
  return mapTimed(text, (_key, a, rest) => (files.has(a) && rest.startsWith(`${from}: `) ? `${to}: ${rest.slice(from.length + 2)}` : null));
}

function applyReplace(text: string, expect: string[], add: string[]): string {
  if (expect.length === 0) return text;
  const lines = text.split("\n");
  const at = lines.findIndex((_l, i) => expect.every((e, j) => lines[i + j] === e));
  if (at < 0) return text;
  // 置き換えたあとの行がもうあれば（当て済み）何もしない
  const firstNew = add[0] !== undefined ? parseTimedLine(add[0])?.key : undefined;
  const firstOld = parseTimedLine(expect[0])?.key;
  if (firstNew !== undefined && firstNew !== firstOld && lines.some((l) => parseTimedLine(l)?.key === firstNew)) return text;
  lines.splice(at, expect.length, ...add);
  return lines.join("\n");
}

/** 操作を 1 つ当てる（当てる所がなければ text のまま） */
export function applyNoteOp(text: string, op: MeetingNoteOp): string {
  switch (op.kind) {
    case "created":
      return text;
    case "append":
      return applyAppend(text, op.lines);
    case "speaker":
      return applySpeaker(text, op.entries);
    case "rename":
      return applyRename(text, op.audio, op.from, op.to);
    case "replace":
      return applyReplace(text, op.expect, op.lines);
  }
}

/** 操作を順に当てる */
export const applyNoteOps = (text: string, ops: readonly MeetingNoteOp[]) => ops.reduce(applyNoteOp, text);
