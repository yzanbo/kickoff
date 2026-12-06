// 別ウィンドウで押した、本体で走らせる項目（Command の fromPopout）の頼み。runCommandKey・runCommand が送り、メインのウィンドウの殻（useCommandShortcuts）が受けて走らせる
import { onWindowMessage, postToMainWindow } from "@/foundation/ui/navigation/windowBus";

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

/** メインのウィンドウを前に出して、そこで走らせてもらう */
export const runInMainWindow = (request: MainCommandRequest): void => postToMainWindow("runCommand", request);

/** メインのウィンドウの殻: 別ウィンドウから頼まれた項目を受ける（やめるときは返り値を呼ぶ） */
export const onMainCommandRequest = (run: (request: MainCommandRequest) => void): (() => void) => onWindowMessage("runCommand", run);
