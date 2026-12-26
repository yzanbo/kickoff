// Kickoff が決めた名前のフォルダ・ファイルを、画面では日本語の名前で見せるための読み替え（純粋）。
// 土台と下の機能（添付・⌘K など）も名前を出すが、どのフォルダがどの機能のものかは知らないので、ここには形だけを置き、中身は持ち主の機能が書く
import { baseName, parentPath } from "./path";

/** どちらの関数も、place はフォルダのある置き場（省けばふつうのノート）。置き場によっては、同じ名前が利用者のフォルダのことがある */
export interface PathNaming {
  /** 一覧の行に出す名前（path はノートのフォルダからの相対）。自分の分でなければ null */
  label(path: string, place?: string): string | null;
  /** タブ・題・⌘K など、名前だけを 1 つ出す所の名前（どのタスクのものかも分かるように「0142 設計」）。自分の分でなければ null */
  title(path: string, place?: string): string | null;
}

/** いくつかの読み替えを 1 つにする（先に答えたものを使う） */
export function joinNamings(list: readonly PathNaming[]): PathNaming {
  const first = (read: (naming: PathNaming) => string | null): string | null => {
    for (const naming of list) {
      const name = read(naming);
      if (name !== null) return name;
    }
    return null;
  };
  return { label: (path, place) => first((n) => n.label(path, place)), title: (path, place) => first((n) => n.title(path, place)) };
}

/** 途中のフォルダも読み替えたパス（`_recordings/会議.md` なら「_録音/会議.md」） */
export function shownPath(path: string, naming: PathNaming, place?: string): string {
  const shown: string[] = [];
  for (let at: string | null = path; at !== null && at !== ""; at = parentPath(at)) shown.unshift(naming.label(at, place) ?? baseName(at));
  return shown.join("/");
}

/** 読み替えたフォルダの本当の名前（英語）に当てるのに要る文字の数（頭の「_」は数えない）。1 文字でも当てると、タスクの中のファイルがほぼ全部出る */
const MIN_REAL_NAME_QUERY = 2;
const withoutMark = (name: string): string => name.replace(/^_/, "").toLowerCase();

/**
 * 名前での絞り込みに当たるか（大文字・小文字を区別しない）: ファイルの名前と画面の名前（題・読み替えたフォルダの名前）はどこかに、
 * 読み替えたフォルダの本当の名前は頭から打ったときだけ当てる。読み替えないフォルダの名前では当てない（名前での絞り込みは、もともとファイルの名前だけを見る）
 */
export function matchesName(path: string, query: string, naming: PathNaming, place?: string): boolean {
  const shown = [baseName(path), naming.title(path, place) ?? ""];
  const real: string[] = [];
  for (let at: string | null = path; at !== null && at !== ""; at = parentPath(at)) {
    const label = naming.label(at, place);
    if (label === null) continue;
    shown.push(label);
    real.push(withoutMark(baseName(at)));
  }
  const head = withoutMark(query);
  return shown.join(" ").toLowerCase().includes(query.toLowerCase()) || (head.length >= MIN_REAL_NAME_QUERY && real.some((name) => name.startsWith(head)));
}

/** パスで探すときに当てる文（本当のパスと、画面に見えているパス。同じなら 1 つ） */
export function searchablePath(path: string, naming: PathNaming, place?: string): string {
  const shown = shownPath(path, naming, place);
  return shown === path ? path : `${path} ${shown}`;
}
