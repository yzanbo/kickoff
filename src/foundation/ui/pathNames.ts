// ノートのフォルダ・ファイルの、画面に出す名前（決まった名前は日本語に読み替える）。どの名前を読み替えるかは、持ち主の機能が pathNames に出す。
// 名前を変える欄・新しい名前の計算には使わない（画面の名前でファイルを作ってしまうため、いつも本当の名前を使う）
import { baseName } from "@shared/foundation/path";
import { joinNamings, type PathNaming } from "@shared/foundation/pathNames";
import { definePoint } from "./points";

export const pathNames = definePoint<PathNaming>("pathNames");

/** 登録された全部の読み替え（純粋なモデルへ渡す） */
export const pathNaming: PathNaming = {
  label: (path) => joinNamings(pathNames.items()).label(path),
  title: (path) => joinNamings(pathNames.items()).title(path),
};

/** 一覧の行に出す名前（読み替えなければファイル名） */
export const pathLabel = (path: string): string => pathNaming.label(path) ?? baseName(path);

/** 名前だけを 1 つ出す所（タブ・題・お知らせ）の名前（読み替えなければファイル名。決まったフォルダは一覧と同じ名前） */
export const pathTitle = (path: string): string => pathNaming.title(path) ?? pathLabel(path);
