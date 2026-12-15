// aiConfig の画面の保存（キーは kickoff:aiConfig:<名前>）
import { defineSettings, flag, number } from "@/foundation/ui/storage";

export const storage = defineSettings("aiConfig", {
  /** 左の一覧の幅（ピクセル） */
  listWidth: number(240),
  /** 左の一覧を隠しているか */
  listHidden: flag(false),
});
