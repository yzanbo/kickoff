// 部品の外からダイアログを開く頼み（GitHub の新しい issue・マージの確認・DB の接続など。ノート・チャットの発言の右クリックからも開けるように）。
// 描くのは App と別ウィンドウに 1 つずつの DialogHost（AppShell が置く）。画面の中に描かないので、書いている途中でほかのプロジェクトへ移っても残る。
// 開いている間に次を開いたら、前のものの上に重ねる（替えると、前のものの書きかけが消え、答えを待っている人（askDialog）に答えが返らない）
import { Fragment, type ReactNode } from "react";
import { createCell, useCell } from "@/foundation/ui/store";

interface OpenedDialog {
  key: number;
  render: (close: () => void) => ReactNode;
  close: () => void;
}

/** 開いているもの（開いた順。後ろほど上に重なる） */
const opened = createCell<readonly OpenedDialog[]>([]);
let seq = 0;

/** ダイアログを開く（render は、そのダイアログを閉じる関数を受けて描く。開くたびに作り直す） */
export function openDialog(render: (close: () => void) => ReactNode): void {
  const key = ++seq;
  const close = () => opened.set((list) => list.filter((d) => d.key !== key));
  opened.set((list) => [...list, { key, render, close }]);
}

/**
 * 答えを返すダイアログを開き、答えを待つ（render は答えを渡す done を受けて描く。done を呼ぶと閉じる）。
 * 答えるのは最初の done だけ（決めたあとに閉じる知らせ（Esc・背景と同じ）から done がもう一度来ても答え直さない）
 */
export const askDialog = <T,>(render: (done: (answer: T) => void) => ReactNode): Promise<T> =>
  new Promise<T>((resolve) => {
    let answered = false;
    openDialog((close) =>
      render((answer) => {
        if (answered) return;
        answered = true;
        resolve(answer);
        close();
      }),
    );
  });

/** openDialog で開いたダイアログを描く所 */
export function DialogHost() {
  return useCell(opened).map(({ key, render, close }) => <Fragment key={key}>{render(close)}</Fragment>);
}
