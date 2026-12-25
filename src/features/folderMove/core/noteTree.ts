// 引っ越しの手順を作る間だけ使う、フォルダの中の写し。名前の変更をここで先に行い、ぶつかるかを確かめながら手順にする（ディスクには触らない）

/** フォルダの中の 1 つ（path は根からの相対） */
export interface TreeEntry {
  path: string;
  dir: boolean;
}

/** 根からの相対のパスで書いた手順 */
export type PlanStep = { op: "mkdir"; path: string } | { op: "rename"; from: string; to: string } | { op: "rmdir"; path: string };

/** Finder が作る、フォルダの見た目の覚え（これだけなら空とみなす） */
export const FINDER_FILE = ".DS_Store";

export interface TreeNode {
  name: string;
  dir: boolean;
  /** 動かす前のパス */
  was: string;
  children: Map<string, TreeNode>;
}

// Mac の標準のディスクは、濁点の分け方と大文字・小文字の違いを同じ名前とみなす
const keyOf = (name: string): string => name.normalize("NFC").toLowerCase();

export class NoteTree {
  private readonly root: TreeNode = { name: "", dir: true, was: "", children: new Map() };
  readonly steps: PlanStep[] = [];

  constructor(entries: readonly TreeEntry[]) {
    for (const { path, dir } of [...entries].sort((a, b) => a.path.split("/").length - b.path.split("/").length)) {
      const parts = path.split("/");
      const parent = this.find(parts.slice(0, -1).join("/"));
      const name = parts[parts.length - 1];
      parent?.children.set(keyOf(name), { name, dir, was: path, children: new Map() });
    }
  }

  find(path: string): TreeNode | null {
    if (path === "") return this.root;
    let node: TreeNode | undefined = this.root;
    for (const part of path.split("/")) node = node?.children.get(keyOf(part));
    return node ?? null;
  }

  has(path: string): boolean {
    return this.find(path) !== null;
  }

  /** フォルダの中の名前（途中で動かしても崩れないよう写しで返す。フォルダでなければ空） */
  names(path: string): string[] {
    const node = this.find(path);
    return node?.dir ? [...node.children.values()].map((n) => n.name).sort((a, b) => a.localeCompare(b)) : [];
  }

  mkdir(path: string): void {
    if (this.has(path)) return;
    const { parent, name } = this.placeOf(path);
    parent.children.set(keyOf(name), { name, dir: true, was: "", children: new Map() });
    this.steps.push({ op: "mkdir", path });
  }

  /** 名前を変える（呼ぶ側が、行き先が空いていて、行き先の親があることを確かめてから呼ぶ） */
  move(from: string, to: string): void {
    const node = this.find(from);
    if (!node || this.has(to)) throw new Error(`引っ越しの手順を作れません: ${from} → ${to}`);
    const old = this.placeOf(from);
    old.parent.children.delete(keyOf(old.name));
    const { parent, name } = this.placeOf(to);
    node.name = name;
    parent.children.set(keyOf(name), node);
    this.steps.push({ op: "rename", from, to });
  }

  /** 空のフォルダなら消す（消したら true） */
  rmdirIfEmpty(path: string): boolean {
    const node = this.find(path);
    if (!node?.dir || [...node.children.values()].some((n) => n.name !== FINDER_FILE)) return false;
    const { parent, name } = this.placeOf(path);
    parent.children.delete(keyOf(name));
    this.steps.push({ op: "rmdir", path });
    return true;
  }

  /** 中のファイルの、動かす前と後のパス */
  files(): { was: string; path: string }[] {
    const out: { was: string; path: string }[] = [];
    const walk = (node: TreeNode, at: string) => {
      for (const child of node.children.values()) {
        const path = at ? `${at}/${child.name}` : child.name;
        if (child.dir) walk(child, path);
        else out.push({ was: child.was, path });
      }
    };
    walk(this.root, "");
    return out;
  }

  private placeOf(path: string): { parent: TreeNode; name: string } {
    const at = path.lastIndexOf("/");
    const parent = this.find(at < 0 ? "" : path.slice(0, at));
    if (!parent?.dir) throw new Error(`引っ越しの手順を作れません（親のフォルダがない）: ${path}`);
    return { parent, name: path.slice(at + 1) };
  }
}
