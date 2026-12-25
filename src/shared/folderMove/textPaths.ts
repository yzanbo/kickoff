// 文の中に書かれた前のパスを、いまのパスにする（リンクの行き先は core/textLinks.ts。ここは、文にそのまま書かれた「タスク/番号_名前/設計.md」の形）。
// 実物に当たるいちばん長い所までを替え、残りは書いてあるまま残す。前の名前だけの文字（「タスク/」）と、ひな形（「タスク/NNNN_名前」）は替えない。
// 替えたあとの文に当てても変わらない（前のフォルダの名前から始まるものだけを見るため）
import { OLD_RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/relocate";
import { CANDIDATE_FOLDER, parseTaskFolder, TASK_ROOT } from "@shared/tasks/names";
import { OLD_CANDIDATE_FOLDER, OLD_TASK_ROOT } from "@shared/tasks/oldNames";
import { movedInTask } from "@shared/tasks/relocate";

/** 決まった名前のフォルダの中のもの（置き場のフォルダからの相対）の、前のパスといまのパス */
export type PathPair = readonly [from: string, to: string];

/** 1 つの置き場の、前のパスの引き方 */
export interface OldPaths {
  /** 前のパスの、いまのパス（いまはないものなら null） */
  get(from: string): string | null;
  /** いまのパスにあるか */
  has(to: string): boolean;
  /** 前のフォルダのすぐ下にあったものの名前（長い順。短い名前が、長い名前の頭に当たらないように） */
  names(from: string): readonly string[];
  /** その番号のタスクのフォルダ（1 つに決まらなければ null） */
  folderOf(number: number): string | null;
}

const NFC = (text: string): string => text.normalize("NFC");

export function oldPathsOf(pairs: readonly PathPair[]): OldPaths {
  const moved = new Map<string, string>();
  const now = new Set<string>();
  const children = new Map<string, Set<string>>();
  const folders = new Map<number, Set<string>>();
  for (const [from, to] of pairs) {
    const old = NFC(from);
    moved.set(old, to);
    now.add(NFC(to));
    const cut = old.lastIndexOf("/");
    if (cut >= 0) {
      const parent = old.slice(0, cut);
      children.set(parent, (children.get(parent) ?? new Set()).add(old.slice(cut + 1)));
    }
    const [root, folder, ...rest] = to.split("/");
    const number = root === TASK_ROOT && folder && rest.length === 0 ? parseTaskFolder(NFC(folder))?.number : undefined;
    if (number !== undefined) folders.set(number, (folders.get(number) ?? new Set()).add(folder));
  }
  const names = new Map([...children].map(([parent, set]) => [parent, [...set].sort((a, b) => b.length - a.length)]));
  return {
    get: (from) => moved.get(NFC(from)) ?? null,
    has: (to) => now.has(NFC(to)),
    names: (from) => names.get(NFC(from)) ?? [],
    folderOf: (number) => {
      const found = folders.get(number);
      return found?.size === 1 ? [...found][0] : null;
    },
  };
}

/** 文の中の、前のフォルダの名前の始まり（別の名前の終わりには当てない: 「_録音/」「サブタスク/」「会議録音/」。ひらがなの後ろは、助詞のことが多いので当てる） */
const ROOTS = new RegExp(`(?<![_A-Za-z0-9ー\\p{Script=Han}\\p{Script=Katakana}\\p{M}])(?:${OLD_TASK_ROOT}|${OLD_RECORDING_NOTE_FOLDER})/`, "gu");
/** 知らない名前の番号付きのフォルダ（名前を変えたタスク）。区切りの記号・省いた書き方（…・*）・符号化した名前は、どこまでが名前か分からないので当てない */
const NUMBERED = /^(\d{4})_[^/\n`"'<>|…*%{}]{1,200}(?=\/)/;
/** パスの続き（ファイルの名前まで。空白は「仕様レビュー 2.md」の番号の前だけ） */
const REST_FILE = /^\/((?:[^\s/`"'<>|)\]」』、。]+\/)*[^\s/`"'<>|)\]」』、。]+?(?: [1-9]\d*(?: 回目)?)?\.[A-Za-z0-9]{1,8})(?![A-Za-z0-9])/;
/** 名前の終わり（続きの文字か拡張子があれば、別の名前か、名前の後ろに文が続いている） */
const NAME_ENDS = /^(?:$|\.(?![A-Za-z0-9])|[^\p{L}\p{N}_.-])/u;

/** text の at から name が始まるか（濁点を分けた書き方でも当てる）。当たった長さ（当たらなければ 0） */
function matched(text: string, at: number, name: string): number {
  if (text.startsWith(name, at)) return name.length;
  const split = name.normalize("NFD");
  return split !== name && text.startsWith(split, at) ? split.length : 0;
}

interface Hit {
  end: number;
  to: string;
}

/** 前のパス from まで読んだ所（end）から、名前が当たる限り先へ読む（1 つも当たらなければ null） */
function readOn(text: string, from: string, end: number, paths: OldPaths): Hit | null {
  let hit: Hit | null = null;
  while (text[end] === "/") {
    const start = end + 1;
    let next: { name: string; length: number } | null = null;
    for (const name of paths.names(from)) {
      const length = matched(text, start, name);
      // 番号付きのフォルダとファイルは、後ろに文が続いていても当てる
      if (length === 0 || (!NAME_ENDS.test(text.slice(start + length, start + length + 2)) && parseTaskFolder(name) === null && !name.includes("."))) continue;
      // フォルダ「仕様レビュー」と、その名前で始まる前のファイル「仕様レビュー 2.md」を取り違えない
      if (/^ [1-9]\d*(?: 回目)?\.md/i.test(text.slice(start + length, start + length + 12))) continue;
      next = { name, length };
      break;
    }
    if (next === null) break;
    from = `${from}/${next.name}`;
    end = start + next.length;
    // 「タスク候補」だけなら、前の名前の話をしている文かもしれないので替えない
    if (from !== `${OLD_TASK_ROOT}/${OLD_CANDIDATE_FOLDER}`) hit = { end, to: paths.get(from) ?? from };
  }
  return hit;
}

/** 前のパスの始まり（at）から、当たる所までを読む。exact なら、番号だけでは探さない（どのプロジェクトのパスか分からないとき） */
function readPath(text: string, at: number, root: string, paths: OldPaths, exact: boolean): Hit | null {
  const hit = readOn(text, root, at + root.length, paths);
  if (hit !== null && (exact || root !== OLD_TASK_ROOT || NAME_ENDS.test(text.slice(hit.end, hit.end + 2)))) return furtherIn(text, hit, paths);
  if (exact || root !== OLD_TASK_ROOT) return null;
  // 当たった名前に続きがあるなら、いまの名前がたまたま頭と同じだけの、名前を変えたタスクかもしれない
  const numbered = byNumber(text, at, paths);
  return hit !== null && (numbered === null || numbered.to === TASK_ROOT) ? hit : numbered;
}

/** 名前を変えたタスクのパスは、番号からいまのフォルダを引く。中のものまで当たらなければ、どこまでが名前か分からないので、置き場の名前だけを替える（番号から探し直せる） */
function byNumber(text: string, at: number, paths: OldPaths): Hit | null {
  const start = at + OLD_TASK_ROOT.length + 1;
  const rest = text.slice(start, start + 260);
  const folder = /^\d{4}_/.test(rest) ? paths.folderOf(Number(rest.slice(0, 4))) : null;
  if (folder === null) return null;
  const named = NUMBERED.exec(rest);
  if (named) {
    const end = start + named[0].length;
    const inside = readOn(text, `${OLD_TASK_ROOT}/${folder}`, end, paths) ?? furtherIn(text, { end, to: `${TASK_ROOT}/${folder}` }, paths);
    if (inside.end > end) return inside;
  }
  return { end: start - 1, to: TASK_ROOT };
}

/** タスクのフォルダまで当たったあとの続きが、もっと前の名前（「設計.md」など）なら、いまの名前の場所にする */
function furtherIn(text: string, hit: Hit, paths: OldPaths): Hit {
  const [root, folder, ...inner] = hit.to.split("/");
  if (root !== TASK_ROOT || !folder || folder === CANDIDATE_FOLDER || inner.length > 0) return hit;
  const rest = REST_FILE.exec(text.slice(hit.end, hit.end + 300));
  const name = parseTaskFolder(NFC(folder))?.name;
  if (!rest || name === undefined) return hit;
  const to = movedInTask(rest[1], name, name).map((p) => `${hit.to}/${p}`).find((p) => paths.has(p));
  return to === undefined ? hit : { end: hit.end + rest[0].length, to };
}

/** 文の始まりから「/」の前までが、どの置き場のフォルダを指すか（分からなければ null = 書かれたノートのプロジェクトのものとして、名前がぴったり当たるものだけを替える） */
export type AreaBefore = (before: string) => OldPaths | null;

/** 置き場のフォルダの絶対パスから引く AreaBefore（置き場の中に別の置き場があるときは、内側のもの） */
export function areaBeforeOf(areas: readonly { root: string; paths: OldPaths }[]): AreaBefore {
  const roots = [...areas].sort((a, b) => b.root.length - a.root.length);
  return (before) => roots.find(({ root }) => before.endsWith(root))?.paths ?? null;
}

/** 文にそのまま書かれた前のパスを、いまのパスにする。own = 相対のパスを引く置き場（なければ、置き場のフォルダから書いたものだけを替える） */
export function movedTextPaths(text: string, own: readonly OldPaths[], areaBefore: AreaBefore = () => null): string {
  let out = "";
  let done = 0;
  for (const m of text.matchAll(ROOTS)) {
    const at = m.index;
    if (at < done) continue;
    const root = m[0].slice(0, -1);
    const inPath = text[at - 1] === "/";
    const before = inPath ? text.slice(Math.max(0, at - 600), at - 1) : "";
    // Web の住所の中は、ノートのパスではない
    if (inPath && /[a-z]+:\/\/[^\s"'<>]*$/i.test(before) && !/file:\/\/[^\s"'<>]*$/i.test(before)) continue;
    const area = inPath ? areaBefore(before) : null;
    const candidates = area ? [area] : own;
    let found: Hit | null = null;
    for (const paths of candidates) if ((found = readPath(text, at, root, paths, inPath && area === null))) break;
    if (found === null) continue;
    out += text.slice(done, at) + found.to;
    done = found.end;
  }
  return out + text.slice(done);
}
