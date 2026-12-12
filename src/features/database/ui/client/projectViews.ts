// database がプロジェクトの画面の表（projectViews）に出す画面: DB クライアント（この Mac のアプリの中だけ）
import { Database } from "lucide-react";
import { DATABASE_VIEW_NAME } from "@shared/database/viewNames";
import type { ProjectViewDef } from "@/features/projects/ui";
import { DatabaseViewPage } from "./projectViewPages";

export const databaseView: ProjectViewDef = {
  id: "db",
  ...DATABASE_VIEW_NAME,
  tip: "DB クライアント",
  icon: Database,
  group: "db",
  order: 80,
  desktopOnly: true,
  places: ["toolPanel", "chatSide"],
  followsWorkplace: true,
  chatSide: {
    hint: (where) => `DB クライアント（SQLite は${where}のファイル）`,
    bare: true,
    popout: (at, where) => ({ route: { kind: "database", ...at }, title: `DB — ${where}` }),
  },
  Page: DatabaseViewPage,
};
