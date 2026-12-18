// 取り込み待ちのフォルダの取り込み方（コアと画面で同じに読む）: 取り込んだあとの状態・名前の頭の印を外したフォルダの名前・つなぐチャットの名前の読み方
import type { TaskState } from "@shared/chat/chatTask";
import { parseTaskFolder, stripTaskMark } from "./names";

/** 取り込んだあとの状態（控えがあれば控えのとおり、なければ名前の頭の印。印もなければ仕様作成） */
export const importStateOf = (p: { mark: TaskState | null; backup: { state: TaskState } | null }): TaskState => p.backup?.state ?? p.mark ?? "spec_writing";

/** 名前の頭の印を外したフォルダの名前（番号の部分はそのまま。印がなければ同じ名前） */
export function unmarkedFolderName(folder: string): string {
  const name = parseTaskFolder(folder)?.name ?? folder;
  const { name: stripped, mark } = stripTaskMark(name);
  return mark === null ? folder : `${folder.slice(0, folder.length - name.length)}${stripped}`;
}

/** 番号で始まるチャットの名前（「0063_名前」「0072 【仕様済】名前」の形。区切りは「_」か空白） */
const NUMBERED_TITLE = /^(\d{4,})[_ 　]+(.*)$/;

/** 番号で始まるチャットの名前の番号と、番号と頭の印を外した名前（番号で始まらなければ null。外すと空になるなら名前は null = 変えない） */
export function numberedChatTitle(title: string): { number: number; title: string | null } | null {
  const m = NUMBERED_TITLE.exec(title.trim());
  if (!m) return null;
  const number = Number(m[1]);
  if (!Number.isSafeInteger(number) || number < 1) return null;
  const rest = stripTaskMark(m[2].trim()).name;
  return { number, title: rest || null };
}
