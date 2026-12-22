/** 要素をいちばん内側で含む欄の覚える名前（パネルの根の data-panel-key）。どの欄にもなければ undefined */
const panelKeyOf = (target: EventTarget | null): string | undefined =>
  target instanceof Element ? target.closest<HTMLElement>("[data-panel-key]")?.dataset.panelKey : undefined;

/**
 * ピントのある要素を、いちばん内側で含んでいる欄の覚える名前。どの欄にもなければ undefined。
 * 入れ子の欄（チャットの中の右の欄）でキーを押したとき、外側の欄（チャットタブのパネル）が同じキーで動かないようにするため
 */
export const focusedPanelKey = (): string | undefined => panelKeyOf(document.activeElement);

/** ピントが、この欄の中にある入れ子の別の欄にあるか（そのときは、この欄はキーを受け取らない） */
export function focusInNestedPanel(key: string): boolean {
  const inner = document.activeElement instanceof Element ? document.activeElement.closest<HTMLElement>("[data-panel-key]") : null;
  if (!inner || inner.dataset.panelKey === key) return false;
  return inner.parentElement?.closest(`[data-panel-key="${CSS.escape(key)}"]`) != null;
}

/** 最後に押した・ピントが入った要素の欄（欄の外を押したら undefined） */
let lastPanelKey: string | undefined;
let watching = false;

/** 押した・ピントが入った欄を覚え始める（欄の部品が出たときに 1 回。ウィンドウごと） */
export function watchPanelFocus(): void {
  if (watching) return;
  watching = true;
  for (const type of ["pointerdown", "focusin"] as const) window.addEventListener(type, (e) => (lastPanelKey = panelKeyOf(e.target)), true);
}

/** ウィンドウの中身そのものの欄（左に一覧を並べた別ウィンドウ。欄の外にピントがあっても、タブのキーはこの欄に効く） */
let windowPanelKey: string | undefined;

/** 別ウィンドウの中身: このウィンドウの欄を決める（描いている間だけ。やめるときは返り値を呼ぶ） */
export function declareWindowPanel(key: string): () => void {
  windowPanelKey = key;
  return () => (windowPanelKey = undefined);
}

// ウィンドウの中身そのものの欄（declareWindowPanel。なければ null）
export const declaredWindowPanel = (): string | null => windowPanelKey ?? null;

/** その欄が、ウィンドウの中身そのものか（タブがなければ、⌘W でウィンドウを閉じる） */
export const isWindowPanel = (key: string): boolean => key === windowPanelKey;

/** ダイアログ・メニューが開いているか（開いている間は、タブを閉じる・替えるキーで欄を動かさない。そちらが先に受ける） */
export const overlayOpen = (): boolean => document.querySelector("dialog[open], [role=menu]") !== null;

/**
 * 欄が見えていて触れるか。ほかの画面に替わった欄（ボードに替えたチャットのパネルなど）は外れるか隠れ、
 * 閉じたツールパネル・下のパネルは書きかけを保つために要素を残して inert にしている
 */
const panelShown = (key: string): boolean =>
  [...document.querySelectorAll<HTMLElement>("[data-panel-key]")].some((el) => el.dataset.panelKey === key && el.checkVisibility() && el.closest("[inert]") === null);

/**
 * タブを閉じるキー（⌘W）が相手にする欄: ピントのある欄。ピントがどこにもない（閉じたタブの中身にピントがあって消えた）ときは、最後に押した・ピントが入った欄
 * （続けて押すと次のタブも閉じる）。欄の外を押した・その欄がもう見えていないなら、ウィンドウの中身そのものの欄（declareWindowPanel）、
 * それもなければ undefined（見えない欄のタブを閉じたり開き直したりしないため）
 */
export function tabKeysPanelKey(): string | undefined {
  const active = document.activeElement;
  if (active !== null && active !== document.body) return focusedPanelKey() ?? windowPanelKey;
  return lastPanelKey !== undefined && panelShown(lastPanelKey) ? lastPanelKey : windowPanelKey;
}

/** タブのキー（⇧⌘T・⌘}・⌘{・別ウィンドウで開く）が相手にする欄（ダイアログ・メニューが開いている間は undefined。そちらが先に受ける） */
export const tabKeysTarget = (): string | undefined => (overlayOpen() ? undefined : tabKeysPanelKey());
