// AI の get_user_view に返す DB クライアントの説明（土台の viewDescribers に出す）: 前に出しているタブの接続とテーブル。
// AI に見せない接続は、DB の AI のツールと同じく接続の名前も出さない
import type { ViewDescriber } from "@/foundation/ui/shell/viewDescribers";
import { readSetting } from "@/foundation/ui/storage";
import { dbConnectionsStore } from "@/features/database/ui/state/connectionsStore";
import { storage } from "@/features/database/ui/storage";

export const databaseDescriber: ViewDescriber = {
  view: "db",
  describe: ({ projectId, surface }) => {
    const state = readSetting(storage.settings.tabs(surface));
    const active = state.tabs.find((t) => t.key === state.active) ?? null;
    if (!active) return { kind: "database", connection: null, table: null, project_id: projectId };
    const connection = dbConnectionsStore.get(projectId).data?.find((c) => c.id === active.connection_id) ?? null;
    if (connection?.ai_access === "none") return { kind: "page", label: "DB（AI に見せない接続なので、接続の名前・テーブルは返しません）", project_id: projectId };
    // 接続がまだ読めていなければ見せない接続かもしれないので、番号だけ返してテーブルの名前は返さない
    return { kind: "database", connection: connection?.name ?? `接続 ${active.connection_id}`, table: connection && active.kind === "table" ? active.name : null, project_id: projectId };
  },
};
