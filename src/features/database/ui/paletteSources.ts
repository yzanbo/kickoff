// database が ⌘K に出す探す対象: DB のテーブル・DB の接続（画面の中の仲間。初めは ON。並びはブランチの下。行は ./paletteSource.tsx）と、AI の open_tool_view で開く接続・テーブル
import type { PaletteViewSource } from "@/features/palette/ui";
import { defineAiToolViewItem, type AiToolViewAt } from "@/features/chat/ui";
import { openViewFromPalette } from "@/features/projects/ui";
import { databaseView } from "./client/projectViews";
import { dbConnectionRecentRef, dbTableRecentRef, dbTableTargetOf } from "./dbPaletteModel";
import { useDbConnectionSection, useDbTableSection } from "./paletteSource";

/** テーブル・ビューは、いまつないでいる接続のものだけ（⌘K からはつなぎに行かない） */
export const dbTablePaletteSource: PaletteViewSource = { id: "dbTables", label: "DB のテーブル", order: 130, byDefault: true, useSection: useDbTableSection };

/** 接続は、つないでいないものも出す（選ぶと「DB」の画面でその接続を選ぶ） */
export const dbConnectionPaletteSource: PaletteViewSource = { id: "dbConnections", label: "DB の接続", order: 140, byDefault: true, useSection: useDbConnectionSection };

/** 作業場所に付く「DB」の画面への頼みに添える作業場所（本体なら省く） */
const workplaceOf = (at: AiToolViewAt) => (at.worktree ? { worktree: at.worktree } : {});

/** AI の open_tool_view で開く接続（⌘K の行の ↵ と同じく「DB」でその接続を選ぶ。作業場所は頼んだチャットの作業場所） */
export const dbConnectionAiItem = defineAiToolViewItem({
  kind: "db_connection",
  open: (item, at) => openViewFromPalette(at.projectId, databaseView.id, { kind: "dbConnection", connectionId: item.connection_id, ...workplaceOf(at) }),
  recent: (item, at) => dbConnectionRecentRef(at.projectId, item.connection_id, at.worktree),
});

/** AI の open_tool_view で開くテーブル・ビュー（「DB」でそのタブを開く） */
export const dbTableAiItem = defineAiToolViewItem({
  kind: "db_table",
  open: (item, at) => openViewFromPalette(at.projectId, databaseView.id, { kind: "dbTable", table: dbTableTargetOf(item), ...workplaceOf(at) }),
  recent: (item, at) => dbTableRecentRef(at.projectId, dbTableTargetOf(item), at.worktree),
});
