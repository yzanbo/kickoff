// ピントのある所が受ける操作（殻のコマンド ⌘R・⌥⌘I が呼ぶ。app/renderer/commands.ts）。部品は出ている間だけ useCommandHandler で受け、
// ピントが自分の中にあるときだけ動いて true を返す（ほかは false。どれも受けなければキーを奪わない）
import { commandHandler } from "./commandHandler";

/** いま見ているものを取り直す（⌘R。ブラウザのタブはページを読み込み直す。どれも受けなければ、殻がピントのある範囲の取り直すボタンを押す = Kickoff の画面は読み込み直さない） */
export const refreshFocused = commandHandler();
/** いま見ているものを取り直す項目の id（殻の項目と、取り直すボタンの説明に添えるキーが同じものを読む） */
export const REFRESH_COMMAND_ID = "view.refresh";

/** ピントのある所の開発者ツールを開く・閉じる（⌥⌘I。ブラウザのタブはそのページの開発者ツール。どれも受けなければ、アプリのメニューが Kickoff の画面の開発者ツールを開く） */
export const devtoolsOfFocused = commandHandler();
