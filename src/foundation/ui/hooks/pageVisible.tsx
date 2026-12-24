// 隠して残す画面（裏のタブ・閉じたパネル・覆われた会話の欄など）が、中の部品に「見えているか」を配る。
// top layer に出すもの（ダイアログ・メニュー・ポップオーバー）は、元の画面を隠しても前面に残るので、これを読んで自分で引っ込む・閉じる
import { createContext, useContext, type ReactNode } from "react";

const PageVisibleContext = createContext(true);

/** 自分を含む画面が見えているか（隠して残す画面の外では true） */
export const usePageVisible = (): boolean => useContext(PageVisibleContext);

/** 隠して残す画面の中身を包む（外の画面が見えていなければ、visible が true でも見えていない） */
export function PageVisible({ visible, children }: { visible: boolean; children: ReactNode }) {
  const outer = usePageVisible();
  return <PageVisibleContext.Provider value={outer && visible}>{children}</PageVisibleContext.Provider>;
}
