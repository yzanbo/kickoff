// 画面に重ねて出すもの（ダイアログ・メニュー・ポップオーバー）が、押したキーを先に受けるか。後ろの画面のキー（Esc・タブを閉じる・前の画面など）は、これを見て譲る。
// <dialog> は role を書かないので、[role=dialog] では見つからない（[role=dialog] を持つのはポップオーバー）。見分け方を使う所ごとに書かないように、ここに置く
// （上に重なるものの数を購読するのは kit/overlayCount。キーを受けないトーストも数えるので、キーの判定には使わない）

/** ダイアログが開いているか（どれも showModal で開くので、開いている間は後ろの画面に触れない。ピントがどこにもないときに押したキーも、ダイアログのもの） */
export const dialogOpen = (): boolean => document.querySelector("dialog[open]") !== null;

/** ダイアログ・メニューが開いているか */
export const overlayOpen = (): boolean => document.querySelector("dialog[open], [role=menu]") !== null;

/** ポップオーバー（kit/Popover）の中で押したキーか（後ろの画面にも触れるので、開いているかではなく、押した所で見る） */
export const inPopover = (target: EventTarget | null | undefined): boolean => (target as Element | null | undefined)?.closest?.("[role=dialog]") != null;

/** 外側のクリックと閉じるキーで閉じる層（hooks/useDismiss を使うポップオーバー・メニューなど）の要素（開いたボタンなど、中とみなすものも） */
export type Layer = () => (HTMLElement | null)[];

/** いま開いている層（開いた順）。yieldsKey は、閉じるキーを後ろの画面へ渡すか。under は、層を開いたときにもう開いていたダイアログ（層は、その上に出る） */
const layers: { layer: Layer; yieldsKey: () => boolean; under: ReadonlySet<Element> }[] = [];

const openDialogs = (): Element[] => [...document.querySelectorAll("dialog[open]")];

/** 層を、いちばん上に開いたものとして足す（閉じたら返り値を呼ぶ） */
export function openLayer(layer: Layer, yieldsKey: () => boolean = () => false): () => void {
  const opened = { layer, yieldsKey, under: new Set(openDialogs()) };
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
export const insideLaterLayer = (layer: Layer, target: Node): boolean =>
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
