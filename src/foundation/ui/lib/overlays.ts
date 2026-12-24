// 画面に重ねて出すもの（ダイアログ・メニュー・ポップオーバー）が、押したキーを先に受けるか。後ろの画面のキー（Esc・タブを閉じる・前の画面など）は、これを見て譲る。
// <dialog> は role を書かないので、[role=dialog] では見つからない（[role=dialog] を持つのはポップオーバー）。見分け方を使う所ごとに書かないように、ここに置く
import { hasAppModifier, type KeyInput } from "./keys";

/** 見えているもの（画面ごと隠れたものは、要素が残っていても数えない。閉じる・外す前にキーが来ることがある） */
const shownAll = (selector: string): Element[] => [...document.querySelectorAll(selector)].filter((el) => el.checkVisibility());

const openDialogs = (): Element[] => shownAll("dialog[open]");

/** ダイアログが開いているか（どれも showModal で開くので、開いている間は後ろの画面に触れない。ピントがどこにもないときに押したキーも、ダイアログのもの） */
export const dialogOpen = (): boolean => openDialogs().length > 0;

/** ダイアログ・メニューが開いているか */
export const overlayOpen = (): boolean => shownAll("dialog[open], [role=menu]").length > 0;

const around = (at: EventTarget | null | undefined, selector: string): Element | null => (at as Element | null | undefined)?.closest?.(selector) ?? null;

/** ポップオーバー（kit/Popover）の中で押したキーか（後ろの画面にも触れるので、開いているかではなく、押した所で見る） */
export const inPopover = (target: EventTarget | null | undefined): boolean => around(target, "[role=dialog]") !== null;

/**
 * 受けた要素の中に描いた重なり（ダイアログ・ポップオーバー・メニュー）から届いた知らせか。
 * 重なりは画面では別の所に出るが、React の知らせは部品の木を、DOM の知らせは要素の木を伝わって、描いた側の部品まで届く。
 * layers: 見分ける重なり（省けばどれも。"dialog" なら、後ろに触れないダイアログだけ）
 */
export const fromInnerOverlay = (e: { target?: EventTarget | null; currentTarget?: EventTarget | null }, layers = "dialog, [popover]"): boolean =>
  around(e.target, layers) !== around(e.currentTarget, layers);

/**
 * 受けた部品の中に描いた重なりの中で押したキーか（外側の部品は使わない。画像を大きく見て押した Esc で、後ろの入力欄が AI を止めないように）。
 * ダイアログの中のキーはどれも。ポップオーバー・メニューの中のキーは ⌘ の付かないものだけ（⌘S・⌘F などその場所のキーは、上に小さな箱が出ていても外側の部品が受ける）。
 * React の知らせだけを見る（window で聞く受け手は、どこで押したキーも受けて自分で見分ける）
 */
export const innerOverlayKey = (e: KeyInput): boolean =>
  e.nativeEvent !== undefined && (fromInnerOverlay(e, "dialog") || (!hasAppModifier(e) && fromInnerOverlay(e)));

// ---- モーダルのダイアログ（出すのは hooks/useModalDialog）

export interface Modal {
  /** 初めて開いた順（nextModalOrder。画面が隠れて引っ込め、戻って出し直しても変わらない） */
  order: number;
  /** 出したあとにピントを置く所（null なら、ブラウザが置いた所のまま） */
  focusTarget: () => HTMLElement | null;
  /** 外側（背景）を押すと閉じるか（書きかけを持つものは閉じない） */
  closesOutside: () => boolean;
}

/** いま出しているモーダルのダイアログ（下から重なる順） */
const modals = new Map<HTMLDialogElement, Modal>();
let lastOrder = 0;

/** ダイアログを初めて開いた順の番号 */
export const nextModalOrder = (): number => ++lastOrder;

function raise(dialog: HTMLDialogElement, modal: Modal): void {
  modals.delete(dialog);
  modals.set(dialog, modal);
  // 出すと、ブラウザが中の最初の押せる所へピントを移す（最後にピントのあった所も、そこに替わる）ので、置く所は先に決める
  const target = modal.focusTarget();
  dialog.showModal();
  target?.focus({ preventScroll: true });
}

/**
 * モーダルで出す（返り値は、出しているものから外す。閉じるのは呼ぶ側）。
 * 隠れていた画面が戻ると、中に描いたダイアログが先に出る（effect は子が先）ので、あとから開いたものを上に重ね直す
 */
export function openModal(dialog: HTMLDialogElement, modal: Modal): () => void {
  raise(dialog, modal);
  const later = [...modals].filter(([el, m]) => m.order > modal.order && el.open).sort(([, a], [, b]) => a.order - b.order);
  for (const [el, m] of later) {
    el.close();
    raise(el, m);
  }
  return () => void modals.delete(dialog);
}

/** いちばん上に出ているモーダルのダイアログ（なければ null。ほかのダイアログと後ろの画面には触れない） */
export const topModal = (): HTMLDialogElement | null => [...modals.keys()].findLast((dialog) => dialog.open) ?? null;

/** el が、出しているダイアログの後ろにあるか（触れないので、window で聞くキーも受けない。ダイアログは文書の中では描いた部品の中にあるので、ピントが el の中かだけでは分からない） */
export function behindModal(el: Element | null): boolean {
  const top = topModal();
  return top !== null && !top.contains(el);
}

// ---- 外側のクリックと閉じるキーで閉じる層

/** 外側のクリックと閉じるキーで閉じる層（hooks/useDismiss を使うポップオーバー・メニューなど）の要素（開いたボタンなど、中とみなすものも） */
export type Layer = () => (HTMLElement | null)[];

interface LayerActions {
  /** 閉じるキーを後ろの画面へ渡すか */
  yieldsKey?: () => boolean;
  /** 外側を押したときと同じに閉じる（閉じるのを止めている間は何もしない） */
  dismiss?: () => void;
}

/** いま開いている層（開いた順）。under は、層を開いたときにもう開いていたダイアログ（層は、その上に出る） */
const layers: (Required<LayerActions> & { layer: Layer; under: ReadonlySet<Element> })[] = [];

/** 層を、いちばん上に開いたものとして足す（閉じたら返り値を呼ぶ） */
export function openLayer(layer: Layer, { yieldsKey = () => false, dismiss = () => {} }: LayerActions = {}): () => void {
  const opened = { layer, yieldsKey, dismiss, under: new Set(openDialogs()) };
  layers.push(opened);
  return () => void layers.splice(layers.indexOf(opened), 1);
}

/**
 * いちばん上に開いている層か（閉じるキーは、これだけが受ける）。後から開いた層（この中から開いたメニューなど）か、後から開いたダイアログ（上に出した ⌘K など）があれば、そちらが上。
 * ダイアログは並べて置くので、文書の中の順からは開いた順を読めない。層を開いたときにもう開いていたもの（under）のほかを、後から開いたものとみなす
 */
export function isTopLayer(layer: Layer): boolean {
  const top = layers.at(-1);
  return top?.layer === layer && openDialogs().every((dialog) => top.under.has(dialog));
}

/** target が層（箱と、それを開いたボタンなど）の中にあるか */
export const insideLayer = (layer: Layer, target: Node): boolean => layer().some((el) => el?.contains(target));

/** target が、layer より後に開いた層（その中から開いたメニューなど）の中にあるか */
const insideLaterLayer = (layer: Layer, target: Node): boolean =>
  layers.slice(layers.findIndex((opened) => opened.layer === layer) + 1).some((later) => insideLayer(later.layer, target));

/** target が、layer より上に出たもの（後から開いた層・ダイアログ）の中にあるか */
export function insideAbove(layer: Layer, target: Node): boolean {
  const under = layers.find((opened) => opened.layer === layer)?.under;
  return insideLaterLayer(layer, target) || openDialogs().some((dialog) => !under?.has(dialog) && dialog.contains(target));
}

/** いちばん上に開いている層が、閉じるキーを受けるか（window の捕捉で Esc を受ける物は、これを見て譲る。ふだんの段階なら、層が止めるので届かない） */
export function layerTakesKey(): boolean {
  const top = layers.at(-1);
  return top !== undefined && !top.yieldsKey();
}

/**
 * target を含む、いま開いている層の要素（ポップオーバー・メニューと、それを開いたボタンなど）。後から開いた層から順に。
 * 開いたボタンにピントを置いたまま、開いた中身を相手にするキー（⌘R で取り直す。kit/refreshKey.ts）が読む
 */
export const layersHolding = (target: Node): HTMLElement[][] =>
  layers
    .map(({ layer }) => layer().filter((el): el is HTMLElement => el !== null))
    .filter((els) => els.some((el) => el.contains(target)))
    .reverse();

// ---- 画面を見せる

/**
 * 重ねて開いているものを上から閉じて、画面を見せる（⌘K で選んだ・Mac の通知を押したなど、画面を替えるときに呼ぶ。閉じないと、替わった画面が後ろに隠れて見えず、触れない）。
 * 閉じるのは、外側を押すと閉じるものだけ。書きかけを持つダイアログ（外側を押しても閉じない）に当たったら、それと、その下は残す
 */
export function revealPage(): void {
  const dialogs = [...modals].filter(([dialog]) => dialog.open).reverse();
  const kept = dialogs.find(([, modal]) => !modal.closesOutside())?.[0];
  for (const { under, dismiss } of [...layers].reverse()) if (!kept || under.has(kept)) dismiss();
  for (const [dialog] of dialogs) {
    if (dialog === kept) return;
    dialog.close();
  }
}
