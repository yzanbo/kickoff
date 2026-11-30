// 外のアプリの保存（外部のターミナルとして開くアプリ。外部のブラウザはコアの設定 external_browser）
import { choice, defineSettings } from "@/foundation/ui/storage";
import { EXTERNAL_TERMINALS } from "@shared/foundation/ipc";

export const storage = defineSettings("external", {
  /** 外部のターミナルとして開くアプリ（EXTERNAL_TERMINALS の id） */
  terminal: choice(EXTERNAL_TERMINALS.map((t) => t.id), "terminal"),
});
