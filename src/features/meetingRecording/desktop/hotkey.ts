// ほかのアプリの上でも効くキー（Electron の globalShortcut。Kickoff が前に出ていなくても、ウィンドウがなくても効く）
import { globalShortcut } from "electron";
import { errorMessage } from "@shared/foundation/errors";

export function createHotkey(opts: { onPress(): void; log(message: string): void; notify(title: string, body: string): void }) {
  /** いま登録しているキー（null = 登録していない） */
  let current: string | null = null;
  /** 登録できなかったと知らせたキー（同じキーで何度も知らせない） */
  let failed: string | null = null;
  return {
    /** キーを替える（同じなら何もしない）。登録できなければ知らせる（ほかのアプリ・製品版と開発版の取り合い・形の誤り） */
    set(accelerator: string) {
      if (accelerator === current) return;
      if (current) globalShortcut.unregister(current);
      current = null;
      let error: string | null = null;
      try {
        if (globalShortcut.register(accelerator, opts.onPress)) current = accelerator;
        else error = "ほかのアプリが使っています";
      } catch (e) {
        error = errorMessage(e);
      }
      // 登録できたら覚えを消す（別のキーに替えてから戻して、また登録できないときも知らせるため）
      if (error === null) {
        failed = null;
        return;
      }
      if (failed === accelerator) return;
      failed = accelerator;
      opts.log(`会議の録音のキー ${accelerator} を登録できません: ${error}`);
      opts.notify("会議の録音のキーを使えません", `${accelerator} を登録できませんでした（${error}）。設定で別のキーにしてください`);
    },
  };
}
