// ピントのある所が受ける操作（殻のコマンド ⌘R・⌥⌘I が呼ぶ。app/renderer/commands.ts）。部品は出ている間だけ useCommandHandler で受け、
// ピントが自分の中にあるときだけ動いて true を返す（ほかは false。どれも受けなければキーを奪わない）
import { commandHandler } from "@/foundation/ui/commands";

/** いま見ているものを取り直す（⌘R。ブラウザのタブはページを読み込み直す。どれも受けなければ何もしない = Kickoff の画面は読み込み直さない） */
export const refreshFocused = commandHandler();

/** ピントのある所の開発者ツールを開く・閉じる（⌥⌘I。ブラウザのタブはそのページの開発者ツール。どれも受けなければ、アプリのメニューが Kickoff の画面の開発者ツールを開く） */
export const devtoolsOfFocused = commandHandler();
