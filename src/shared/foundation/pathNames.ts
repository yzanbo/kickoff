// Kickoff が決めた名前のフォルダ・ファイルを、画面では日本語の名前で見せるための読み替え（純粋）。
// 土台と下の機能（添付・⌘K など）も名前を出すが、どのフォルダがどの機能のものかは知らないので、ここには形だけを置き、中身は持ち主の機能が書く
import { baseName, parentPath } from "./path";

export interface PathNaming {
  /** 一覧の行に出す名前（path はノートのフォルダからの相対）。自分の分でなければ null */
  label(path: string): string | null;
  /** タブ・題・⌘K など、名前だけを 1 つ出す所の名前（どのタスクのものかも分かるように「0142 設計」）。自分の分でなければ null */
  title(path: string): string | null;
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
  return { label: (path) => first((n) => n.label(path)), title: (path) => first((n) => n.title(path)) };
}

/** 途中のフォルダも読み替えたパス（`_recordings/会議.md` なら「_録音/会議.md」） */
export function shownPath(path: string, naming: PathNaming): string {
  const shown: string[] = [];
  for (let at: string | null = path; at !== null && at !== ""; at = parentPath(at)) shown.unshift(naming.label(at) ?? baseName(at));
  return shown.join("/");
}

/**
 * 名前で絞るときに当てる文: ファイルの名前と、読み替えた名前（題と、読み替えたフォルダの本当の名前・画面の名前）。
 * 読み替えないフォルダの名前は入れない（名前での絞り込みは、もともとファイルの名前だけを見る）
 */
export function searchableName(path: string, naming: PathNaming): string {
  const words = [baseName(path), naming.title(path) ?? ""];
  for (let at: string | null = path; at !== null && at !== ""; at = parentPath(at)) {
    const label = naming.label(at);
    if (label !== null) words.push(baseName(at), label);
  }
  return words.join(" ");
}

/** パスで探すときに当てる文（本当のパスと、画面に見えているパス。同じなら 1 つ） */
export function searchablePath(path: string, naming: PathNaming): string {
  const shown = shownPath(path, naming);
  return shown === path ? path : `${path} ${shown}`;
}
