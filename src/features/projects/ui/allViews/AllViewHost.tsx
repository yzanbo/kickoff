import { Suspense } from "react";
import type { AllViewId } from "@/foundation/ui/navigation/router";
import { AllViewContext, resolveAllView } from "./allViews";

/**
 * 「全」の画面の真ん中（表 allViews から URL の画面の名前で引く。このウィンドウで使えない画面は全プロジェクト）。
 * いまのプロジェクトはないので、周り（右サイドバー・下のパネル・⌘N）はどの画面でも同じ扱い（App が routeProjectId の null で決める）
 */
export function AllViewHost({ id }: { id: AllViewId }) {
  const view = resolveAllView(id);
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
