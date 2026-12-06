// キー操作の土台（日本語入力の変換中か・キーをここで使い切る・押している修飾キー・Mac か・ピントの枠を出すキーか）。どの欄・どの部品でも同じ決まりにする（React に依存しない）。
// どのキーを押したかは、キーの登録の一覧の宣言で判定する（matchKeyOf。キーの書き方ごとの比べ方は matchKey）

/** キーの知らせ（DOM の KeyboardEvent と React の KeyboardEvent のどちらでも。テストでは中身だけの物を渡せる） */
export interface KeyInput {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  keyCode?: number;
  /** DOM の KeyboardEvent の、変換中か */
  isComposing?: boolean;
  /** React の KeyboardEvent（変換中かは元の知らせにある） */
  nativeEvent?: { isComposing?: boolean };
  /** 押したときにピントのあった要素（文字を打つ欄の中かを見る） */
  target?: EventTarget | null;
}

/** EditContext で文字を受ける要素か（ファイルのエディタの Monaco。書ける要素（contenteditable）にしないので、isContentEditable は false のまま） */
const hasEditContext = (el: HTMLElement): boolean => (el as HTMLElement & { editContext?: unknown }).editContext != null;

/** 文字を打つ欄か（input・textarea・書ける要素・EditContext で受ける要素。エディタの中も。DOM のない所（テスト）ではいつも false） */
export const isTextField = (el: EventTarget | null | undefined): boolean =>
  typeof HTMLElement !== "undefined" &&
  (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement || (el instanceof HTMLElement && (el.isContentEditable || hasEditContext(el))));

/**
 * 日本語入力の変換中のキーか（変換を確定する Enter・変換をやめる Esc・候補を選ぶ ↑↓ は、アプリの操作に使わない）。
 * 変換を確定する Enter で isComposing を立てない環境もあるので、変換中の印の keyCode 229 も見る
 */
export function isComposing(e: KeyInput): boolean {
  return Boolean(e.isComposing || e.nativeEvent?.isComposing) || e.keyCode === 229;
}

/**
 * このキーをここで使い切る（既定の動きにも、パネルを閉じる Esc などのほかの受け手にも渡さない）。
 * immediate: React の知らせなら、元の知らせの同じ所の受け手（window で聞くパネルの Esc など）にも渡さない
 */
export function consumeKey(
  e: { preventDefault(): void; stopPropagation(): void; nativeEvent?: { stopImmediatePropagation(): void } },
  { immediate = false }: { immediate?: boolean } = {},
): void {
  e.preventDefault();
  e.stopPropagation();
  if (immediate) e.nativeEvent?.stopImmediatePropagation();
}

/** Mac（iPhone・iPad も）か。ブラウザから開いたときは、開いた端末で決まる */
export const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform);

/**
 * アプリのショートカットの修飾キー（⌘K・⌘クリックなど）を押しているか: Mac は ⌘ だけ（Control は付けない）、ほかは Ctrl だけ。
 * Mac の Control は入力欄の編集のキー（⌃K 行末まで消す・⌃F / ⌃B / ⌃N カーソルを動かす・⌃T 入れ替えなど）なので、アプリで受けない
 */
export function hasAppModifier(e: Pick<KeyInput, "metaKey" | "ctrlKey">, mac = IS_MAC): boolean {
  return mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

/** 修飾キーと、押しても文字にも操作にもならないキー（ロックのキーなど）の key */
const MODIFIER_KEYS = new Set(["Shift", "Meta", "Control", "Alt", "AltGraph", "CapsLock", "Fn", "FnLock", "OS", "Hyper", "Super", "Symbol", "SymbolLock", "NumLock", "ScrollLock"]);

/** 修飾キーだけを押したか（ピントの枠を出す操作とみなさない・キーを覚える欄では続くキーを待つ） */
export const isModifierKey = (e: Pick<KeyInput, "key">): boolean => MODIFIER_KEYS.has(e.key);

/**
 * ピントの枠（キーボードで操作しているときの枠）を出すキー操作か。修飾キーだけ・⌘ / ⌃ / ⌥ を押しながらのキー（ショートカット）は除く。
 * ブラウザの :focus-visible は Shift だけでもキーボードの操作とみなし、マウスで押したボタンに枠を出すため（app/inputModality.ts）
 */
export function isFocusRingKey(e: KeyInput): boolean {
  return !isModifierKey(e) && !e.metaKey && !e.ctrlKey && !e.altKey;
}

/** F キーの key（F1〜F24。キーボードが出すのはこの範囲） */
export const FUNCTION_KEY = /^F([1-9]|1[0-9]|2[0-4])$/;

/** ショートカットになりうるキーか（⌘・⌃・⌥ か F のキー。ほかは文字の入力と欄の中の動きなので、一覧を引かない・入れ子の文書から渡し直さない） */
export const mayBeShortcut = (e: KeyInput): boolean => e.metaKey || e.ctrlKey || e.altKey || FUNCTION_KEY.test(e.key);

/**
 * 中で押したキーを自分で redispatchKey で渡し直す iframe に付ける印（HtmlFrame）。印のない入れ子の文書のキーは、文書が使わなければ
 * アプリのメニューから戻ってくる（shell/appMenu.ts）。印のある枠から戻ってきたのは、画面が使わなかったキー
 */
export const keyForwardingFrameProps = { "data-forwards-keys": "" } as const;

/** 自分でキーを渡し直す枠か（keyForwardingFrameProps の印） */
export const forwardsKeys = (el: Element): boolean => el.hasAttribute("data-forwards-keys");

/**
 * 入れ子の文書（iframe・webview）の中で押したキーを、その要素で押したキーとして画面に渡し直す（中で押したキーは、外の文書の keydown に届かない）。
 * 外の受け手（どこでも効くキー・その要素を置いた場所のキー）が使ったら（preventDefault）true
 */
export function redispatchKey(el: Element, key: KeyInput & { repeat?: boolean }): boolean {
  const { metaKey, ctrlKey, altKey, shiftKey } = key;
  const event = new KeyboardEvent("keydown", { key: key.key, code: key.code ?? "", metaKey, ctrlKey, altKey, shiftKey, repeat: key.repeat ?? false, bubbles: true, cancelable: true, composed: true });
  return !el.dispatchEvent(event);
}
