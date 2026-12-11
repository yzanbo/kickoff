// snippets の画面の API（ほかの機能から読むもの）
import { storage } from "./storage";

/** ほかの機能も読む保存の設定（宣言は ./storage.ts） */
export const snippetsSettings = { rowHidden: storage.settings.barHidden } as const;
