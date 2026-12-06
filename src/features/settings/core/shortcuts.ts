// いまのショートカットの一覧（画面のメインのウィンドウが知らせる。メモリに覚えるだけで保存しない）と、AI の list_shortcuts に返す文。
// 一覧を持つのは画面（キーの登録の一覧と、利用者が変えたキーは画面の保存）なので、コアは知らされた最後の一覧を読むだけ
import { shortcutQueryMatcher } from "@shared/settings/shortcutQuery";
import type { ShortcutReportRow } from "@shared/settings/shortcuts";

export class ShortcutsRegistry {
  private rows: readonly ShortcutReportRow[] | null = null;

  /** 知らされた一覧で置き換える */
  report(rows: readonly ShortcutReportRow[]): void {
    this.rows = rows;
  }

  /** 最後に知らされた一覧（画面がまだ知らせていなければ null） */
  read(): readonly ShortcutReportRow[] | null {
    return this.rows;
  }
}

/** 読み方の絞り込み（query: 名前・効く場所・まとまりの名前の一部か、キー。changedOnly: 既定から変えた行だけ） */
export interface ShortcutsQuery {
  query?: string;
  changedOnly?: boolean;
}

/** キーの並びの文（なければ「なし」） */
const keysText = (keys: readonly string[]): string => (keys.length > 0 ? keys.join(" / ") : "なし");

/** 1 行の文（変えた行は既定のキーを、変えられないキーはその印を添える） */
function rowLine(row: ShortcutReportRow): string {
  const marks = [row.changed && `変えた。既定は ${keysText(row.default_keys)}`, !row.changeable && "変えられない"].filter(Boolean);
  return `- ${row.title}: ${keysText(row.keys)}（${row.where}）${marks.map((m) => `［${m}］`).join("")}`;
}

/** AI に返す文: 合う行の数と読み方の説明、まとまりごとの行（知らされていなければ、そう返す） */
export function shortcutsText(rows: readonly ShortcutReportRow[] | null, { query = "", changedOnly = false }: ShortcutsQuery = {}): string {
  if (rows === null) return "Kickoff の画面がまだショートカットを知らせていません。Kickoff のウィンドウが開いていれば、少し待ってからもう一度読んでください。";
  const match = shortcutQueryMatcher(query);
  const shown = rows.filter((row) => (!changedOnly || row.changed) && match([row.title, row.where, row.group], row.each_keys));
  const filters = [query.trim() && `「${query.trim()}」に合うもの`, changedOnly && "既定から変えたもの"].filter(Boolean).join("のうち");
  if (shown.length === 0) return filters ? `${filters}はありません。` : "ショートカットはありません。";
  const changed = shown.filter((row) => row.changed).length;
  const head = `ショートカット ${shown.length} 件${filters ? `（${filters}）` : ""}${changed > 0 && !changedOnly ? `。うち ${changed} 件は利用者が既定から変えた` : ""}。キーは Mac の記号（⌘ Command・⌥ Option・⌃ Control・⇧ Shift）で、「（）」は効く場所。`;
  const groups = [...new Set(shown.map((row) => row.group))];
  return [head, ...groups.flatMap((group) => [`## ${group}`, ...shown.filter((row) => row.group === group).map(rowLine)])].join("\n");
}
