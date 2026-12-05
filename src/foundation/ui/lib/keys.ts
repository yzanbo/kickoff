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
}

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

/**
 * 押している ⌘ の組み合わせ（⌘Enter・⌘⇧Enter で使われるボタンを、押している間だけ光らせる）。
 * ⌘ を押していない・Ctrl / Option も押しているときは null
 */
export type HeldMeta = "meta" | "meta-shift" | null;

export function heldMetaOf(e: KeyInput): HeldMeta {
  if (!e.metaKey || e.ctrlKey || e.altKey) return null;
  return e.shiftKey ? "meta-shift" : "meta";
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

/** 修飾キーだけを押したときの key（これだけでは、ピントの枠を出すキーボードの操作とみなさない） */
const MODIFIER_KEYS = new Set(["Shift", "Meta", "Control", "Alt", "CapsLock", "Fn", "FnLock", "OS", "Hyper", "Super", "AltGraph"]);

/**
 * ピントの枠（キーボードで操作しているときの枠）を出すキー操作か。修飾キーだけ・⌘ / ⌃ / ⌥ を押しながらのキー（ショートカット）は除く。
 * ブラウザの :focus-visible は Shift だけでもキーボードの操作とみなし、マウスで押したボタンに枠を出すため（app/inputModality.ts）
 */
export function isFocusRingKey(e: KeyInput): boolean {
  return !MODIFIER_KEYS.has(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey;
}
