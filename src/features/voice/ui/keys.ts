// voice（音声入力・音声モード）のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）
import { localKey } from "@/foundation/ui/commands";

export const voiceKeys = {
  /**
   * 音声入力のある文を書く欄（チャット欄・送信待ちの書き直し・質問の「その他」）と、チャット欄の下の道具にピントがあるとき。
   * Space は ⇧ で文字が変わらないが、前の判定と同じくキーの位置で見る
   */
  toggleDictation: localKey({ id: "voice.toggleDictation", title: "音声入力を始める・止める", keys: "mod+shift+code:Space", where: "文を書く欄" }),
  /** 音声入力の録音中・文字起こし中の欄と、チャット欄の音声モードの間（パネルを閉じるキーには渡さない） */
  cancel: localKey({ id: "voice.cancel", title: "音声入力・音声モードをやめる", keys: "Escape", where: "音声入力の間", required: true }),
};
