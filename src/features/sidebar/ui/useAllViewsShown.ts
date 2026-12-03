// 左のサイドバーの上の「全」の行の表示・非表示（上の段の右クリックのメニューと設定の「表示」の欄が、同じ覚えを同じ形で読み書きする）
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { availableAllViews, type AllViewDef } from "@/features/projects/ui";
import { isAllViewShown, shownAllViews, withAllViewShown } from "./allViewRowsModel";
import { storage } from "./storage";

export function useAllViewsShown() {
  const [shown] = useSetting(storage.settings.allViewsShown);
  // 切り替えの候補はこのウィンドウで使える画面だけ（ブラウザ・スマホで使えない画面は、覚えによらず出さず、選ばせもしない）
  const views = availableAllViews();
  return {
    views,
    /** 左のサイドバーに出す行 */
    rows: shownAllViews(views, shown),
    isShown: (view: AllViewDef) => isAllViewShown(view, shown),
    // メニューを開いたまま続けて切り替えるので、押したときの最新の覚えに重ねる
    setShown: (view: AllViewDef, on: boolean) => writeSetting(storage.settings.allViewsShown, withAllViewShown(readSetting(storage.settings.allViewsShown), view, on)),
  };
}
