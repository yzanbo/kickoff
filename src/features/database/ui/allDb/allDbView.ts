// database が「全」の画面の表（allViews）に出す画面: 全 DB（URL は #/db。アイコンは右サイドバーの「DB」と同じ。DB と同じく、この Mac のアプリの中だけ）。
// 既定は左のサイドバーに出さない。離れる前に、右の DB クライアントの保存していない表の変更を聞く
import { Database } from "lucide-react";
import type { RouteLeaveGuard } from "@/foundation/ui/navigation/router";
import { lazyPart } from "@/foundation/ui/points";
import type { AllViewDef } from "@/features/projects/ui";
import { ALL_DB_ROUTE, isAllDbRoute } from "@/features/database/ui/state/allDbSelection";
import { confirmLeaveAllDb, hasUnsavedInAllDb } from "@/features/database/ui/state/allDbLeave";

export const allDbView: AllViewDef = {
  id: ALL_DB_ROUTE.id,
  label: "全 DB",
  icon: Database,
  order: 60,
  defaultShown: false,
  desktopOnly: true,
  Page: lazyPart(() => import("./AllDbPage").then((m) => ({ default: m.AllDbPage }))),
};

/** ルーターの移動の前: 全 DB の画面からほかの画面へ移るなら、右の DB クライアントの保存していない変更を聞く */
export const leaveAllDb: RouteLeaveGuard = (from, to) => {
  if (!isAllDbRoute(from) || isAllDbRoute(to) || !hasUnsavedInAllDb()) return null;
  return confirmLeaveAllDb("画面を切り替えます。");
};
