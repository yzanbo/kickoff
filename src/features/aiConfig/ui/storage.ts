// aiConfig の画面の保存（キーは kickoff:aiConfig:<名前>）
import { defineSettings, number } from "@/foundation/ui/storage";

export const storage = defineSettings("aiConfig", {
  /** 左の一覧の幅（ピクセル） */
  listWidth: number(270),
});
