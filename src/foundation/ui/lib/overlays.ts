// 画面に重ねて出すもの（ダイアログ・メニュー・ポップオーバー）が、押したキーを先に受けるか。後ろの画面のキー（Esc・タブを閉じる・前の画面など）は、これを見て譲る。
// <dialog> は role を書かないので、[role=dialog] では見つからない（[role=dialog] を持つのはポップオーバー）。見分け方を使う所ごとに書かないように、ここに置く
// （上に重なるものの数を購読するのは kit/overlayCount。キーを受けないトーストも数えるので、キーの判定には使わない）

/** ダイアログが開いているか（どれも showModal で開くので、開いている間は後ろの画面に触れない。ピントがどこにもないときに押したキーも、ダイアログのもの） */
export const dialogOpen = (): boolean => document.querySelector("dialog[open]") !== null;

/** ダイアログ・メニューが開いているか */
export const overlayOpen = (): boolean => document.querySelector("dialog[open], [role=menu]") !== null;

/** ポップオーバー（kit/Popover）の中で押したキーか（後ろの画面にも触れるので、開いているかではなく、押した所で見る） */
export const inPopover = (target: EventTarget | null | undefined): boolean => (target as Element | null | undefined)?.closest?.("[role=dialog]") != null;
