// 左のサイドバーの上の行の表示・非表示は、右クリックのメニューと設定の「表示」で共有する
import { NAV_ROWS_ITEM_NAME } from "@shared/sidebar/settingsNames";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { availableAllViews } from "@/features/projects/ui";
import { isAllViewShown, shownAllViews, withAllViewShown } from "./allViewRowsModel";
import { storage } from "./storage";

/** 上の行の右クリックのメニューと設定の「表示」の欄の名前（同じチェックを置く） */
export const NAV_ROWS_SHOWN_LABEL = NAV_ROWS_ITEM_NAME.label;

/** 行 1 つの表示を切り替えるチェック */
interface NavRowToggle {
  key: string;
  label: string;
  shown: boolean;
  setShown: (on: boolean) => void;
}

export function useNavRowsShown() {
  const [shown] = useSetting(storage.settings.allViewsShown);
  const [newChatShown, setNewChatShown] = useSetting(storage.settings.newChatShown);
  const [searchShown, setSearchShown] = useSetting(storage.settings.searchShown);
  // 切り替えの候補はこのウィンドウで使える画面だけ（ブラウザ・スマホで使えない画面は、覚えによらず出さず、選ばせもしない）。持ち主が自分で出す行も入れない
  const views = availableAllViews().filter((v) => !v.ownRow);
  const toggles: NavRowToggle[] = [
    { key: "newChat", label: "新しいチャット", shown: newChatShown, setShown: setNewChatShown },
    ...views.map((view) => ({
      key: view.id,
      label: view.label,
      shown: isAllViewShown(view, shown),
      // メニューを開いたまま続けて切り替えるので、押したときの最新の覚えに重ねる
      setShown: (on: boolean) => writeSetting(storage.settings.allViewsShown, withAllViewShown(readSetting(storage.settings.allViewsShown), view, on)),
    })),
    { key: "search", label: "検索", shown: searchShown, setShown: setSearchShown },
  ];
  return {
    newChatShown,
    searchShown,
    /** 左のサイドバーに出す「全」の行 */
    allViewRows: shownAllViews(views, shown),
    /** 並びの順のチェック（新しいチャット → 「全」の行 → 検索） */
    toggles,
  };
}
