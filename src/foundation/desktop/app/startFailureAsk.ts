// コアを起動できないときに、どうするかを聞くダイアログを出す（文とボタンは startFailureDialog.ts）
import { dialog, type MessageBoxOptions } from "electron";
import type { StartFailure } from "@/foundation/core/db/startFailure";
import type { FailureAnswer } from "./coreChild";
import { failureDialogOf } from "./startFailureDialog";
import { isQuitting, mainWindow, showMainWindow } from "./window";

/** メインのウィンドウのシートで聞く。親のないダイアログは、閉じるまでメインのプロセスを止めてしまう（終了も受けられない）ので、ウィンドウがなければ先に作る */
export async function askSheet(options: MessageBoxOptions & { cancelId: number }): Promise<number> {
  if (!mainWindow()) showMainWindow();
  const parent = mainWindow();
  if (!parent) return options.cancelId;
  return (await dialog.showMessageBox(parent, { type: "warning", noLink: true, ...options })).response;
}

/** どうするかを聞く。確かめで「やめる」を選んだら、初めの問いに戻る。選べるものがない・終了の片付け中なら unavailable */
export async function askStartFailure(failure: StartFailure, starting: boolean): Promise<FailureAnswer> {
  const question = failureDialogOf(failure, starting);
  if (!question) return "unavailable";
  const last = question.buttons.length - 1;
  while (!isQuitting()) {
    const index = await askSheet({ message: question.message, detail: question.detail, buttons: question.buttons.map((b) => b.label), defaultId: 0, cancelId: last });
    const { answer, confirm } = question.buttons[index] ?? question.buttons[last];
    if (!confirm) return answer;
    if ((await askSheet({ message: confirm.message, detail: confirm.detail, buttons: [confirm.label, "やめる"], defaultId: 1, cancelId: 1 })) === 0) return answer;
  }
  return "unavailable";
}
