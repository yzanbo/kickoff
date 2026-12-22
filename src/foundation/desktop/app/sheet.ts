// メインのウィンドウのシートで聞く
import { dialog } from "electron";
import { mainWindow, showMainWindow } from "./window";

export interface SheetQuestion {
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
}

/**
 * メインのウィンドウのシートで聞く（押したボタンの番号）。親のないダイアログは、閉じるまでメインのプロセスを止めてしまう（終了も受けられない）ので、
 * ウィンドウがなければ先に作る。loadAfter = 作ったウィンドウの画面を読み込む前に待つもの（省けば起動のときと同じ）
 */
export async function askSheet(question: SheetQuestion, loadAfter?: () => Promise<unknown>): Promise<number> {
  if (!mainWindow()) showMainWindow("", loadAfter?.());
  const parent = mainWindow();
  if (!parent) return question.cancelId;
  return (await dialog.showMessageBox(parent, { type: "warning", noLink: true, ...question })).response;
}
