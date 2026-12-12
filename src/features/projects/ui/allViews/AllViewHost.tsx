import { Suspense } from "react";
import type { AllViewId } from "@/foundation/ui/navigation/router";
import { useOpenedHere } from "@/features/palette/ui";
import { allViewRecentRef } from "@/features/projects/ui/recentRefs";
import { AllViewContext, resolveAllView } from "./allViews";

/**
 * 「全」の画面の真ん中（表 allViews から URL の画面の名前で引く。このウィンドウで使えない画面は全プロジェクト）。
 * いまのプロジェクトはないので、周り（ツールパネル・下のパネル・⌘N）はどの画面でも同じ扱い（App が routeProjectId の null で決める）
 */
export function AllViewHost({ id }: { id: AllViewId }) {
  const view = resolveAllView(id);
  // 見せている画面を ⌘K の最近開いたものに覚える（いま見ている間は最近開いたものから除く）
  useOpenedHere(view ? allViewRecentRef(view.id) : null);
  if (!view) return null;
  const { Page } = view;
  return (
    <AllViewContext value={view}>
      <Suspense fallback={null}>
        <Page />
      </Suspense>
    </AllViewContext>
  );
}
