// database が ⌘K に出す探す対象: DB のテーブル・DB の接続（画面の中の仲間。初めは ON。並びはブランチの下。行は ./paletteSource.tsx）
import type { PaletteViewSource } from "@/features/palette/ui";
import { useDbConnectionSection, useDbTableSection } from "./paletteSource";

/** テーブル・ビューは、いまつないでいる接続のものだけ（⌘K からはつなぎに行かない） */
export const dbTablePaletteSource: PaletteViewSource = { id: "dbTables", label: "DB のテーブル", order: 130, byDefault: true, useSection: useDbTableSection };

/** 接続は、つないでいないものも出す（選ぶと「DB」の画面でその接続を選ぶ） */
export const dbConnectionPaletteSource: PaletteViewSource = { id: "dbConnections", label: "DB の接続", order: 140, byDefault: true, useSection: useDbConnectionSection };
