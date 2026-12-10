// メニューバーの一覧の中身の決め方（純粋）: 材料（MenubarSnapshot）から、見出しと行・「ほか N 件」・状態ごとの数を作る。描くのはメイン
import { chatLabelText } from "@shared/chat/chatLabel";
import { EMPTY_CORNER_COUNTS, type CornerCounts, type CountedColumn } from "@shared/chat/stateCounts";
import { COLUMN_LOOKS } from "@shared/chat/stateLooks";
import { COMMON_PROJECT_LABEL } from "@shared/projects/kinds";
import { MENUBAR_STATUS_ORDER, type MenubarChat, type MenubarProject, type MenubarSnapshot } from "./menubar";

/** 1 つの見出しに出す行の数（残りは「ほか N 件…」にまとめる。メニューが画面の高さを超えないように） */
export const MENUBAR_ROWS_PER_SECTION = 5;

/** 行のチャットの名前の長さの上限（長い名前でメニューが画面の幅いっぱいに広がらないように。切るのは名前だけで、タスクの番号と状態は残す） */
export const MENUBAR_TITLE_MAX = 40;

/** 一覧の 1 行 */
export interface MenubarRow {
  chatId: number;
  /** 出す名前（タスクの番号と状態を添え、長い名前は切ったもの。補助コマンドはそのまま出す） */
  title: string;
  column: CountedColumn;
  projectId: number;
  /** プロジェクトの名前（共通のチャットは「共通」） */
  projectName: string;
}

/** 一覧の見出しとその行（状態ごとなら column、プロジェクトごとなら projectId がある） */
export interface MenubarSection {
  label: string;
  column: CountedColumn | null;
  projectId: number | null;
  rows: MenubarRow[];
  /** 出さなかった残りの数（0 なら「ほか N 件…」を出さない） */
  more: number;
}

export interface MenubarModel {
  sections: MenubarSection[];
  /** 隅に数える状態ごとの数（一覧に出せるチャットだけを cornerColumnOf の決め方で数える = 隅の点とアイコンの右の数） */
  counts: CornerCounts;
}

const projectLabel = (project: MenubarProject): string => (project.common ? COMMON_PROJECT_LABEL : project.name);

/** 新しく動いた順（同じ時刻なら ID の大きい順。毎回同じ並びにするため） */
const byRecent = (a: MenubarChat, b: MenubarChat): number => b.activeAt.localeCompare(a.activeAt) || b.id - a.id;

const STATUS_RANK = new Map<CountedColumn, number>(MENUBAR_STATUS_ORDER.map((c, i) => [c, i]));

/** 状態の順（作業中 → 回答待ち → 未読 → 失敗）、同じ状態なら新しく動いた順 */
const byStatus = (a: MenubarChat, b: MenubarChat): number => (STATUS_RANK.get(a.column) ?? 0) - (STATUS_RANK.get(b.column) ?? 0) || byRecent(a, b);

function section(label: string, chats: MenubarChat[], names: ReadonlyMap<number, string>, head: Pick<MenubarSection, "column" | "projectId">): MenubarSection {
  const rows = chats.slice(0, MENUBAR_ROWS_PER_SECTION).map((chat) => ({ chatId: chat.id, title: chatLabelText(chat, "ui", { maxName: MENUBAR_TITLE_MAX }), column: chat.column, projectId: chat.projectId, projectName: names.get(chat.projectId) ?? "" }));
  return { label, ...head, rows, more: chats.length - rows.length };
}

/**
 * メニューバーの一覧と数。並びにないプロジェクト（アーカイブした・消えた）のチャットは、数にも一覧にも入れない（Dock と同じ）。
 * 状態ごと: 作業中 → 回答待ち → 未読 → 失敗の見出し、中は新しく動いた順。プロジェクトごと: サイドバーの並び、中は状態の順 → 新しく動いた順。空の見出しは作らない
 */
export function menubarModel(snapshot: MenubarSnapshot): MenubarModel {
  const names = new Map(snapshot.projects.map((p) => [p.id, projectLabel(p)]));
  const chats = snapshot.chats.filter((chat) => names.has(chat.projectId));
  const counts: CornerCounts = { ...EMPTY_CORNER_COUNTS };
  for (const chat of chats) if (chat.corner) counts[chat.corner]++;
  const sections =
    snapshot.prefs.order === "project"
      ? snapshot.projects.map((p) => section(projectLabel(p), chats.filter((c) => c.projectId === p.id).sort(byStatus), names, { column: null, projectId: p.id }))
      : MENUBAR_STATUS_ORDER.map((column) => section(COLUMN_LOOKS[column].label, chats.filter((c) => c.column === column).sort(byRecent), names, { column, projectId: null }));
  return { sections: sections.filter((s) => s.rows.length > 0), counts };
}
