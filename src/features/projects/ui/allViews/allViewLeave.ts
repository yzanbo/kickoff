// 「全」の画面を離れる前の確かめ（プロジェクトの画面の viewLeave と同じく、中の部品が未保存の登録簿に出した書きかけを聞く）。
// 書きかけを持つ画面（AllViewDef の unsavedSurface）ごとに allViewContributions がルーターに登録する
import { confirmLeave } from "@/foundation/ui/document/leaveLocal";
import { hasUnsaved } from "@/foundation/ui/document/unsaved";
import type { AllViewId, Route, RouteLeaveGuard } from "@/foundation/ui/navigation/router";

const isView = (route: Route, id: AllViewId) => route.name === "allView" && route.id === id;

/** ルーターの移動の前: 画面 id からほかの画面へ移るなら、置き場所 surface の書きかけを聞く（なければ聞かずに通す） */
export const leaveAllView =
  (id: AllViewId, surface: string): RouteLeaveGuard =>
  (from, to) => {
    const inView = (e: { surface: string }) => e.surface === surface;
    if (!isView(from, id) || isView(to, id) || !hasUnsaved(inView)) return null;
    return confirmLeave(inView, { action: "画面を切り替えます。" });
  };
