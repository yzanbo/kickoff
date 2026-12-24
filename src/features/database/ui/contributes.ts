// database が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { AI_DB_QUERY_TOOL } from "@shared/database/tools";
import { keyItems } from "@/foundation/ui/commands";
import { toolRowViews, type ToolRowProps } from "@/features/conversation/ui";
import { lazyPart } from "@/foundation/ui/points";
import { allViewContributions, toolViewContributions } from "@/features/projects/ui";
import { databaseView } from "@/features/database/ui/client/projectViews";
import { appHosts } from "@/foundation/ui/shell/points";
import { dbUnlockHost } from "@/features/database/ui/connection/appHosts";
import { chatDbCleanupHost } from "@/features/database/ui/state/chatSurfaceCleanup";
import { lostTransactionsHost } from "@/features/database/ui/state/lostTransactionsHost";
import { openTargets } from "@/foundation/ui/navigation/open";
import { dockerDbHost, dockerDbTarget } from "@/features/database/ui/client/dockerDbTarget";
import { viewDescribers } from "@/foundation/ui/shell/viewDescribers";
import { databaseSqlTarget } from "@/features/database/ui/ai/openSqlInChat";
import { databaseDescriber } from "@/features/database/ui/client/viewDescriber";
import { allDbView } from "@/features/database/ui/allDb/allDbView";
import { allDbUserView } from "@/features/database/ui/allDb/allDbUserView";
import { userViewAllViews } from "@/features/userView/ui";
import { databaseKeys } from "./keys";
import { paletteSources } from "@/features/palette/ui";
import { dbConnectionAiItem, dbConnectionPaletteSource, dbTableAiItem, dbTablePaletteSource } from "./paletteSources";
import { aiOpenRecents, aiToolViewItems } from "@/features/chat/ui";
import { aiOpenedSqlRecent } from "./dbPaletteModel";

export const contributes = [
  ...toolViewContributions(databaseView),
  // チャットの AI が DB に流した SQL: 開くと全文と「SQL のタブで開く」（結果の文も下に出す）。承認カードは SQL を全文 SQL の色で
  toolRowViews.item({
    match: (name, input) => name === AI_DB_QUERY_TOOL && typeof input.sql === "string",
    Detail: lazyPart<ToolRowProps>(() => import("@/features/database/ui/ai/dbQueryRowView").then((m) => ({ default: m.DbQueryRowDetail }))),
    result: "also",
    ApprovalBody: lazyPart<{ input: Record<string, unknown>; name: string }>(() => import("@/features/database/ui/ai/dbQueryRowView").then((m) => ({ default: m.DbQuerySql }))),
  }),
  appHosts.item(dbUnlockHost),
  appHosts.item(chatDbCleanupHost),
  appHosts.item(lostTransactionsHost),
  appHosts.item(dockerDbHost),
  // Docker の画面の「DB で開く」
  openTargets.item(dockerDbTarget),
  // チャットの AI が開くよう頼んだ SQL（open_sql）
  openTargets.item(databaseSqlTarget),
  // AI の get_user_view に返す、開いている DB のタブ
  viewDescribers.item(databaseDescriber),
  // 左のサイドバーの「全 DB」（真ん中の画面・URL #/db・⌘K の「全 DB を開く」・離れる前の表の変更の確かめ。既定は隠す）
  ...allViewContributions(allDbView),
  // AI の get_user_view に返す、全 DB の右の DB クライアントの前のタブ（見せない接続は名前も出さない）
  userViewAllViews.item(allDbUserView),
  // その場所だけで効くキー（テーブル・列を探す・SQL を流す・絞り込み・結果の表のセル）
  ...keyItems(databaseKeys),
  // ⌘K の「DB のテーブル」「DB の接続」の節（paletteSources.ts）
  paletteSources.item(dbTablePaletteSource),
  paletteSources.item(dbConnectionPaletteSource),
  // AI のツールが SQL のタブを開いた接続を、⌘K の最近開いたものに載せる
  aiOpenRecents.item({ recent: aiOpenedSqlRecent }),
  // AI の open_tool_view で開く接続・テーブル（「DB」で選んで、最近開いたものに AI が開いたと載せる）
  aiToolViewItems.item(dbConnectionAiItem),
  aiToolViewItems.item(dbTableAiItem),
];
