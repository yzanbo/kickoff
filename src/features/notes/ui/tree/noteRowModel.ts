// ノートの一覧の行の見た目と操作の決まり（純粋）: 種類ごとのアイコン・右クリックのメニューに出す項目・新しく作る場所。
// 隠しファイル（isHiddenNotePath）は見るだけ（開く・Finder で表示・パスのコピーだけ。コアも「.」で始まる名前の作る・動かす・保存・ゴミ箱を断る）
import { extensionOf, isSameFileName } from "@shared/foundation/path";
import { isHiddenNotePath, noteFileKindOf, type NoteFileKind } from "@shared/notes/fileKinds";
import type { FixedNoteFolder } from "@shared/notes/types";
import type { TreeNode } from "@/foundation/ui/kit/list/treeModel";
import { parentOf } from "@/features/notes/ui/notePaths";

/**
 * 種類ごとのアイコンを引く名前。土台の FileIcon は名前の拡張子でアイコンを引くので、種類の代表の名前を渡して、同じ種類は同じアイコンにする
 * （.svg の画像・.ogg の音声なども）。text は名前のまま（json・yaml・コードはそれぞれのアイコン）
 */
const KIND_ICON_NAMES: Record<Exclude<NoteFileKind, "text" | "quicklook">, string> = {
  markdown: "note.md",
  html: "note.html",
  csv: "table.csv",
  drawio: "diagram.drawio",
  image: "image.png",
  pdf: "document.pdf",
  video: "video.mp4",
  audio: "audio.mp3",
  docx: "document.docx",
  xlsx: "sheet.xlsx",
  pptx: "slides.pptx",
};

/** クイックルックで見るもののうち、拡張子ではアイコンが合わないもの（iWork はアイコンがないか、.key は鍵になる）を近い Office のアイコンに */
const QUICKLOOK_ICON_NAMES: Record<string, string> = { pages: "document.docx", numbers: "sheet.xlsx", key: "slides.pptx" };

/** ファイルの行のアイコンを引く名前（FileIcon に渡す。フォルダは名前のまま渡す） */
export function noteIconName(name: string): string {
  const kind = noteFileKindOf(name);
  if (kind === "text") return name;
  if (kind === "quicklook") return QUICKLOOK_ICON_NAMES[extensionOf(name) ?? ""] ?? name;
  return KIND_ICON_NAMES[kind];
}

/** 一覧の右クリックで指したもの（node: 右クリックした行。null = 空いている所。many: 選んだいくつかの行の 1 つを右クリックしたときの、選んでいるものすべて） */
export interface NoteMenuTarget {
  node: TreeNode | null;
  many: readonly { path: string; dir: boolean }[] | null;
}

/** 守るフォルダなら動かせない理由（守るフォルダでなければ null） */
export type FixedReasonOf = (path: string) => string | null;

/** 一覧に付いた守るフォルダから、行ごとの理由を引く関数を作る（一覧が届くまでは、どれも守らない。コアも断る） */
export const fixedReasonOf =
  (fixed: readonly FixedNoteFolder[] | undefined): FixedReasonOf =>
  (path) =>
    fixed?.find((f) => isSameFileName(f.path, path))?.reason ?? null;

/** 右クリックのメニューに出す項目（NoteListMenu が描く。Finder で表示・パスのコピーは、どの行にも出す） */
export interface NoteMenuPlan {
  /** 新しいタブで開くファイル（フォルダは開かない。空なら出さない） */
  open: string[];
  /** 新しいノート・フォルダを作る組を出すか（空いている所と、隠しフォルダでないフォルダ） */
  create: boolean;
  /** 「名前を変更」を出すか */
  rename: boolean;
  /** 動かす・ゴミ箱に入れるもの（隠しファイル・隠しフォルダは除く。いくつも選んでいれば守るフォルダも除く。空なら出さない） */
  edit: { path: string; dir: boolean }[];
  /** 名前の変更・移動・ゴミ箱を選べない形で出す理由（守るフォルダを 1 つ指したとき。選べるなら null） */
  fixed: string | null;
}

/** 右クリックで指したものに出す項目 */
export function noteMenuPlan({ node, many }: NoteMenuTarget, fixedOf: FixedReasonOf): NoteMenuPlan {
  if (many) {
    return {
      open: many.filter((n) => !n.dir).map((n) => n.path),
      create: false,
      rename: false,
      edit: many.filter((n) => !isHiddenNotePath(n.path) && fixedOf(n.path) === null).map(({ path, dir }) => ({ path, dir })),
      fixed: null,
    };
  }
  if (!node) return { open: [], create: true, rename: false, edit: [], fixed: null };
  const hidden = isHiddenNotePath(node.path);
  return {
    open: node.dir ? [] : [node.path],
    create: node.dir && !hidden,
    rename: !hidden,
    edit: hidden ? [] : [{ path: node.path, dir: node.dir }],
    fixed: fixedOf(node.path),
  };
}

/** 新しいノート・フォルダを作るフォルダ（隠しフォルダの中には作れないので、その外の近いフォルダ。"" は欄の根） */
export function creatableFolder(folder: string): string {
  let at = folder;
  while (at !== "" && isHiddenNotePath(at)) at = parentOf(at);
  return at;
}
