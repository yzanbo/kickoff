// database が「全」の画面の表（allViews）に出す画面: 全 DB（URL は #/db。アイコンはツールバーの「DB」と同じ。DB と同じく、この Mac のアプリの中だけ）。
// 既定は左のサイドバーに出さない。離れる前に、右の DB クライアントの保存していない表の変更を聞く（unsavedSurface）
import { Database } from "lucide-react";
import { DATABASE_VIEW_NAME } from "@shared/database/viewNames";
import { lazyPart } from "@/foundation/ui/points";
import type { AllViewDef } from "@/features/projects/ui";
import { ALL_DB_ROUTE } from "@/features/database/ui/state/allDbSelection";
import { ALL_DB_SURFACE } from "@/features/database/ui/state/allDbLeave";

export const allDbView: AllViewDef = {
  id: ALL_DB_ROUTE.id,
  label: "全 DB",
  reading: ["ぜんでーたべーす", "zendeetabeesu"],
  words: DATABASE_VIEW_NAME.words,
  icon: Database,
  order: 60,
  defaultShown: false,
  desktopOnly: true,
  unsavedSurface: ALL_DB_SURFACE,
  Page: lazyPart(() => import("./AllDbPage").then((m) => ({ default: m.AllDbPage }))),
};
