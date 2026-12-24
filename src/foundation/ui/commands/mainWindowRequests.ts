// 別ウィンドウで押した、本体で走らせる項目（Command の fromPopout）の頼み。runCommandKey・runCommand が送り、メインのウィンドウの殻（useCommandShortcuts）が受けて走らせる
import { postToMainWindow } from "@/foundation/ui/navigation/mainWindow";
import { onWindowMessage } from "@/foundation/ui/navigation/windowBus";

/** 別ウィンドウから本体のウィンドウで走らせる頼み（digit は 1〜9 をまとめて持つ項目の何番目か） */
export interface MainCommandRequest {
  id: string;
  digit?: number;
}

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** 別ウィンドウで押した fromPopout の項目を、メインのウィンドウで走らせる */
    runCommand: MainCommandRequest;
  }
}

/**
 * 別ウィンドウで走らせられなかった項目の、本体への頼み（fromPopout: "main" の項目を別ウィンドウで押したときだけ。ほかは undefined）。
 * 1〜9 をまとめて持つ項目は、文脈の digit（何番目か）も頼む
 */
export const mainRequestOf = (command: { id: string; fromPopout?: "main" }, ctx: { window: "main" | "popout"; digit?: number }): MainCommandRequest | undefined =>
  ctx.window === "popout" && command.fromPopout === "main" ? { id: command.id, ...(ctx.digit === undefined ? {} : { digit: ctx.digit }) } : undefined;

/** メインのウィンドウを前に出して、そこで走らせてもらう（画面を替える項目かは受ける側が見分け、重ねて開いているものを閉じる） */
export const runInMainWindow = (request: MainCommandRequest): void => postToMainWindow("runCommand", request, { show: "over" });

/** メインのウィンドウの殻: 別ウィンドウから頼まれた項目を受ける（やめるときは返り値を呼ぶ） */
export const onMainCommandRequest = (run: (request: MainCommandRequest) => void): (() => void) => onWindowMessage("runCommand", run);
