// 入力を止める覆い（アプリを終える・更新する前の見直しから、終わるまで）。React を通さず、頼まれたその場で出す
// （描き直しを待つ間に打った文が、見直しのあとに残らないように。隠したウィンドウでは描き直しが遅れることもある）
import "./holdCover.css";

let cover: HTMLDialogElement | null = null;

/** キーの操作も止める（モーダルの外の要素は押せなくなるが、ウィンドウで受けるショートカットは届くため） */
function stopKeys(e: KeyboardEvent) {
  e.preventDefault();
  e.stopImmediatePropagation();
}

/** text を重ねて出し、入力を受けない（出ていれば文だけ替える） */
export function showHoldCover(text: string): void {
  if (cover) {
    cover.textContent = text;
    return;
  }
  cover = document.createElement("dialog");
  cover.className = "dialog floating hold-cover";
  cover.setAttribute("role", "status");
  // Esc・外側を押しても閉じない（閉じるのは hideHoldCover だけ）
  cover.setAttribute("closedby", "none");
  cover.addEventListener("cancel", (e) => e.preventDefault());
  cover.textContent = text;
  document.body.append(cover);
  cover.showModal();
  window.addEventListener("keydown", stopKeys, { capture: true });
}

/** 覆いを外し、入力を戻す（ピントは、出す前の所へブラウザが戻す） */
export function hideHoldCover(): void {
  window.removeEventListener("keydown", stopKeys, { capture: true });
  cover?.close();
  cover?.remove();
  cover = null;
}

const modals = () => [...document.querySelectorAll("dialog:modal")];

/** いまから出るダイアログを見張る（返す関数は、新しく出たものがあるか。前から開いていたものは、この保存の答えを待っているのではないので数えない） */
export function watchDialogs(): () => boolean {
  const before = new Set(modals());
  return () => modals().some((d) => d !== cover && !before.has(d));
}
