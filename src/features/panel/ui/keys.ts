// panel のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）。
// タブの名前を変えるキーは、一覧の物と同じ itemKeys を読む（PanelTab）。ピントのあるペインを右に分けるのは、どこでも効くキー panel.splitRight（./contributes.ts）
import { localKey } from "@/foundation/ui/commands";

export const panelKeys = {
  /**
   * 閉じるキーで閉じる欄（欄の決まりの closeOnEsc。いまはチャットの画面の右の欄）で、ピントが中にあるとき（panelCloseKey.ts）。入れ子の欄では、ピントのあるいちばん内側の欄だけが受ける。
   * ダイアログ・メニューが開いているときは閉じない（そちらが先に受ける）。欄の閉じるボタンの説明にも出す（欄の決まりの closeButton.keys）
   */
  close: localKey({ id: "panel.close", title: "右の欄を閉じる", keys: "Escape", where: "右の欄", required: true }),
};
