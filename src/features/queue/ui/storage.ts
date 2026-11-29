// queue の画面の保存（キーは kickoff:queue:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { defineSettings, family, flag, json, number } from "@/foundation/ui/storage";
import { NO_QUEUED_EDITS, parseQueuedEdits } from "./storedQueuedEdits";

export const storage = defineSettings("queue", {
  /** チャットごとの、送信待ちの指示の書き直し（指示の ID → 書きかけ。ある = 書き直しの欄を開いている。保存した・やめた・たたんだ・送信待ちからなくなった・チャットを消したら消す。useQueuedEdits.ts） */
  queuedEdits: family(json(parseQueuedEdits, NO_QUEUED_EDITS, (v) => Object.keys(v).length === 0), { ids: true }),
  /** 送信待ちの一覧をたたんで 1 行にするか（どのチャットでも同じ） */
  collapsed: flag(true),
  /** 送信待ちの一覧を、中でスクロールさせずにすべて出すか（どのチャットでも同じ） */
  expanded: flag(),
  /** 送信待ちの一覧の高さの上限（px。上端のつまみのドラッグで変える。どのチャットでも同じ） */
  height: number(150),
});
