// 「/」区切りの相対パスと木の補助（純粋な関数。コアのフォルダの中のファイル・画面のエディタとノートの木・スマホが同じものを使う）

/** ホームフォルダを指す印（画面はホームの実際の場所を知らないので、これを渡してコア・メインプロセスが expandHomeWith で展開する） */
export const HOME_FOLDER = "~";

/** "~" と "~/..." をホームフォルダ home に展開する（それ以外はそのまま。コアは expandHome が OS のホームを渡す） */
export function expandHomeWith(p: string, home: string): string {
  if (p === "~") return home;
  return p.startsWith("~/") ? `${home.replace(/\/+$/, "")}${p.slice(1)}` : p;
}

/** 親フォルダ（いちばん上の階層なら null） */
export function parentPath(rel: string): string | null {
  const i = rel.lastIndexOf("/");
  return i < 0 ? null : rel.slice(0, i);
}

/** 名前（最後の部分） */
export function baseName(rel: string): string {
  return rel.slice(rel.lastIndexOf("/") + 1);
}

/** 拡張子（小文字・「.」なし。拡張子のない名前と、名前の先頭の「.」だけのもの（.env など）は null。フォルダの名前の「.」は見ない） */
export function extensionOf(rel: string): string | null {
  const name = baseName(rel);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : null;
}

/** 名前（最後の部分）を、拡張子の前と拡張子（「.」から。なければ ""）に分ける（名前の先頭の「.」だけのもの（.env など）は拡張子なし） */
export function splitExtension(name: string): [stem: string, ext: string] {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
}

/** フォルダとその中の名前をつなぐ（dir が null・"" ならいちばん上の階層） */
export function joinPath(dir: string | null, name: string): string {
  return dir ? `${dir}/${name}` : name;
}

/** rel が dir の中か（dir 自身も含む。"" はすべて） */
export function isUnder(rel: string, dir: string): boolean {
  return dir === "" || rel === dir || rel.startsWith(`${dir}/`);
}

/** rel を見せるために開くフォルダ（親をたどったもの。上から順。いちばん上の階層なら空） */
export function ancestorsOf(rel: string): string[] {
  const out: string[] = [];
  for (let p = parentPath(rel); p; p = parentPath(p)) out.unshift(p);
  return out;
}

/** from を to へ動かしたあとの rel（from そのもの・from のフォルダの中なら付け替える。関係なければそのまま） */
export function remapPrefix(rel: string, from: string, to: string): string {
  if (rel === from) return to;
  return rel.startsWith(`${from}/`) ? `${to}${rel.slice(from.length)}` : rel;
}

/** macOS が同じ名前とみなすか（大文字・小文字と、濁点を合わせた形（NFC）・分けた形（NFD）の違いを見ない。パスどうしでもよい） */
export function isSameFileName(a: string, b: string): boolean {
  const plain = (name: string) => name.normalize("NFC").toLowerCase();
  return plain(a) === plain(b);
}

/**
 * path と同じ名前のファイル・フォルダが、同じフォルダにもうあるか（作る・名前を変える前の確かめ。拡張子まで比べるので、拡張子が違えば別の名前。
 * 大文字・小文字の違いは同じ名前とみなす（macOS のファイル名）。except は名前を変える元（大文字・小文字だけ変えるのは許す））
 */
export function pathTaken(entries: readonly { path: string }[], path: string, except?: string): boolean {
  const target = path.toLowerCase();
  return entries.some((e) => e.path !== except && e.path.toLowerCase() === target);
}

/**
 * 同じ名前があるとき、重ならない名前を作る（Finder の「両方残す」と同じく「a.txt」→「a 2.txt」→「a 3.txt」。フォルダ・拡張子のない名前・「.env」のような名前は後ろに付ける）。
 * taken はその名前がもうあるか（ゴミ箱から戻す・Finder から入れるで同じ付け方にする）
 */
export function numberedName(name: string, taken: (candidate: string) => boolean): string {
  const [stem, ext] = splitExtension(name);
  for (let n = 2; ; n++) {
    const candidate = `${stem} ${n}${ext}`;
    if (!taken(candidate)) return candidate;
  }
}

/** いくつかのパスのうち、ほかのフォルダの中に入っていないものだけ（フォルダと中身を重ねて扱わない。並びは元のまま） */
export function topLevelPaths(paths: readonly string[]): string[] {
  return paths.filter((p) => !paths.some((q) => q !== p && p.startsWith(`${q}/`)));
}

export interface PathTreeNode {
  path: string;
  name: string;
  dir: boolean;
  children: PathTreeNode[];
}

/**
 * 名前の順（大文字・小文字を区別しない。数は数として比べる: 「手順2」は「手順10」の前）。ファイルの木・ノートの一覧・タスク候補で同じ順にする
 * （コアと画面で既定の言語が違っても同じ順になるよう、言語は決めておく）
 */
export const compareNames = (a: string, b: string): number => a.localeCompare(b, "ja", { sensitivity: "base", numeric: true });

/** フォルダを先に、名前の順（compareNames）。木の並び（sortTreeNodes）と、タスク候補を読む順で同じにする */
export const compareTreeItems = (a: { dir: boolean; name: string }, b: { dir: boolean; name: string }): number => Number(b.dir) - Number(a.dir) || compareNames(a.name, b.name);

/** フォルダを先に、名前の順（compareTreeItems）。中の階層も並べ、同じ配列を返す */
export function sortTreeNodes(nodes: PathTreeNode[]): PathTreeNode[] {
  nodes.sort(compareTreeItems);
  for (const node of nodes) sortTreeNodes(node.children);
  return nodes;
}

/** パスの一覧から木を作る（途中のフォルダも出す。並べたいちばん上の階層を返す） */
export function buildPathTree(entries: readonly { path: string; dir: boolean }[]): PathTreeNode[] {
  const root: PathTreeNode = { path: "", name: "", dir: true, children: [] };
  const folders = new Map<string, PathTreeNode>([["", root]]);
  const folderOf = (dir: string): PathTreeNode => {
    const found = folders.get(dir);
    if (found) return found;
    const node: PathTreeNode = { path: dir, name: baseName(dir), dir: true, children: [] };
    folders.set(dir, node);
    folderOf(parentPath(dir) ?? "").children.push(node);
    return node;
  };
  for (const entry of entries) {
    if (entry.dir) folderOf(entry.path);
    else folderOf(parentPath(entry.path) ?? "").children.push({ path: entry.path, name: baseName(entry.path), dir: false, children: [] });
  }
  return sortTreeNodes(root.children);
}
