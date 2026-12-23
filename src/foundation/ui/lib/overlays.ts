// 画面に重ねて出すもの（ダイアログ・メニュー）が、押したキーを先に受けるか。後ろの画面のキー（Esc・タブを閉じるなど）は、これを見て譲る。
// <dialog> は role を書かないので、[role=dialog] では見つからない（[role=dialog] を持つのはポップオーバー）。見分け方を使う所ごとに書かないように、ここに置く
// （上に重なるものの数を購読するのは kit/overlayCount。キーを受けないトーストも数えるので、キーの判定には使わない）

/** ダイアログ・メニューが開いているか */
export const overlayOpen = (): boolean => document.querySelector("dialog[open], [role=menu]") !== null;
