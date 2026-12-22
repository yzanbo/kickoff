// コアを起動できないときに、どうするかを聞く順番（文とボタンは startFailureDialog.ts、ウィンドウに出すのは sheet.ts）
import type { StartFailure } from "@/foundation/core/db/startFailure";
import type { FailureAnswer } from "./coreChild";
import type { SheetQuestion } from "./sheet";
import { failureDialogOf } from "./startFailureDialog";

export interface FailureAskUi {
  /** ウィンドウで聞く（押したボタンの番号） */
  ask: (question: SheetQuestion) => Promise<number>;
  /** 画面の出ているウィンドウがあるか */
  hasWindow: () => boolean;
  isQuitting: () => boolean;
  quit: () => void;
}

/**
 * どうするかを聞く。確かめで「やめる」を選んだら、初めの問いに戻る。選べるものがなければ unavailable。
 * 聞いている間に終了が決まったら later（シートは閉じる。ここで失敗を返すと、終了の途中でもう一度「起動できません」を出してしまう）
 */
export async function askStartFailure(failure: StartFailure, starting: boolean, ui: FailureAskUi): Promise<FailureAnswer> {
  // ウィンドウを閉じて使っていたなら、あとで起動し直す画面がない（画面はコアが配る）ので、起動のときと同じく［終了］にする
  const quits = starting || !ui.hasWindow();
  const question = failureDialogOf(failure, quits);
  if (!question) return "unavailable";
  const last = question.buttons.length - 1;
  while (!ui.isQuitting()) {
    const index = await ui.ask({ message: question.message, detail: question.detail, buttons: question.buttons.map((b) => b.label), defaultId: 0, cancelId: last });
    const { answer, confirm } = question.buttons[index] ?? question.buttons[last];
    // 起動のときの終了は、起動の手順（src/app/desktop/index.ts）が行う
    if (answer === "later" && quits && !starting) ui.quit();
    if (!confirm) return answer;
    if ((await ui.ask({ message: confirm.message, detail: confirm.detail, buttons: [confirm.label, "やめる"], defaultId: 1, cancelId: 1 })) === 0) return answer;
  }
  return "later";
}
