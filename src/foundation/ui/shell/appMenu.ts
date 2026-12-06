// アプリのメニュー（Mac のメニューバー）の、画面の操作を呼ぶ項目。機能が contributes.ts で appMenuItems に出し、殻（AppShell）が startAppMenu で
// 名前（キーの登録の一覧の項目の名前）といまのキーをメインに渡し（キーを変えたら渡し直す）、メインから onRun が届いたら走らせる。
// 画面が先にキーを受けるので、メニューのキーが効くのは画面・ページが使わなかったときだけ（Kickoff のブラウザのページの中で押した ⌘R など。
// F キー・矢印などの Fn の印のキーは、合う項目があればメニューが先）。
// 開発者ツール（DEVTOOLS_MENU_ID）はメインが自分で開き、ブラウザのページにピントがあるときだけここに届く（foundation/desktop/app/appMenu.ts）。
// 入れ子の文書（ブラウザのページ・図・Word などの表示・PDF）で押したキーは画面の keydown に届かないので、文書が使わなかったキーを
// メニューの隠した項目で受けて戻してもらい（appMenuPassKeys）、その文書の要素で押したキーとして渡し直す（receivePassedKey）。
// 2 回押すキーは、入れ子の文書の中でもメインが文書より先に受けて渡す（appMenuSequenceKeys。待っている間も知らせる）
import type { AppMenuItemSpec, AppMenuPassKey, AppMenuPlace, AppMenuSequenceKeys } from "@shared/foundation/ipc";
import {
  acceleratorOf,
  commandContext,
  commands,
  currentKeysOf,
  defaultKeysOf,
  isChangeable,
  keyInputOf,
  menuAcceleratorOf,
  pendingStep,
  readKeyOverrides,
  runCommand,
  runDoubleTap,
  runSequenceKey,
  sequenceKeysOf,
  splitCombo,
  subscribeKeyOverrides,
  type KeyEntry,
  type KeyOverrides,
} from "@/foundation/ui/commands";
import { forwardsKeys, FUNCTION_KEY, redispatchKey } from "@/foundation/ui/lib/keys";
import { definePoint } from "@/foundation/ui/points";
import { appMenuKeys } from "./appMenuKeys";

export interface AppMenuItem {
  /** キーの登録の一覧の id（メニューの名前といまのキーは、その項目から読む） */
  id: string;
  /** 置くメニュー（決まった項目より上） */
  place: AppMenuPlace;
  /** 同じメニューの中の並び（小さいほど上） */
  order: number;
  /** メニューから走らせる（その場所だけで効くキーの項目のように、殻が走らせない項目。省けばコマンドの run） */
  run?(): void;
  /** 入れ子の文書にピントがあっても、文書より先に受ける（タブを閉じる。文書に取られると閉じられなくなるため） */
  first?: true;
}

/** アプリのメニューの画面の操作（key は id、order で並べる） */
export const appMenuItems = definePoint<AppMenuItem>("appMenuItems", { key: (i) => i.id, order: (a, b) => a.order - b.order });

/** メインに渡す項目（名前といまのキーのメニューの書き方。一覧にない id は渡さない。メニューで受けられないキーは省く） */
export function appMenuSpecs(items: readonly AppMenuItem[], entries: readonly KeyEntry[], overrides: KeyOverrides): AppMenuItemSpec[] {
  return items.flatMap(({ id, place, first }) => {
    const entry = entries.find((e) => e.id === id);
    if (!entry) return [];
    const accelerators = currentKeysOf(entry, overrides).flatMap((combo) => menuAcceleratorOf(combo) ?? []);
    return [{ id, place, label: entry.title, accelerators: [...new Set(accelerators)], ...(first ? { first } : {}) }];
  });
}

/**
 * Mac が Fn の印を付けるキー（F1〜F24・矢印・Home・End・PageUp・PageDown・前方削除）。Chromium は、このキーに合うメニューの項目
 * （隠した項目も）があると、画面より先にメニューへ渡して画面には送らないので、戻すキーにすると本体の画面でも効かなくなる。
 * 入れ子の文書が使わなかったかを知る道もないので、文書の中ではこのキーは文書のまま
 */
const MAC_FN_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Delete"]);
const hasMacFnFlag = (key: string): boolean => FUNCTION_KEY.test(key) || MAC_FN_KEYS.has(key);

/**
 * 閉じる頼みのキー（Esc）。入れ子の文書が使わなかった Esc は、その文書を囲む開いたダイアログ（全画面の図など）を閉じる（文書の外で押したのと同じ）。
 * ⌘ も Fn の印もないキーなので、メニューに届くのは画面・文書が使わなかったときだけ。ほかの Esc の操作（選ぶのをやめるなど）には渡さない
 */
const CLOSE_REQUEST: AppMenuPassKey = { combo: "Escape", accelerator: "Escape" };

/**
 * 入れ子の文書が使わなかったときに画面へ戻すキー: どこでも効くキーとその場所だけで効くキーの、いまのキーのうちメニューで受けられるもの
 * （Fn の印のキーは除く）と、閉じる頼みの Esc。画面の操作の項目とアプリのメニューの決まった項目のキーは除く（その項目が受ける）。同じメニューのキーは 1 つだけ
 */
export function appMenuPassKeys(specs: readonly AppMenuItemSpec[], entries: readonly KeyEntry[], overrides: KeyOverrides): AppMenuPassKey[] {
  const menuKeys = Object.values(appMenuKeys).flatMap((entry) => defaultKeysOf(entry).flatMap((combo) => menuAcceleratorOf(combo) ?? []));
  const taken = new Set([...specs.flatMap((spec) => spec.accelerators), ...menuKeys]);
  const keys: AppMenuPassKey[] = [];
  for (const entry of entries) {
    if (!isChangeable(entry)) continue;
    for (const combo of currentKeysOf(entry, overrides)) {
      const accelerator = menuAcceleratorOf(combo);
      if (accelerator === null || taken.has(accelerator) || hasMacFnFlag(splitCombo(combo).key)) continue;
      taken.add(accelerator);
      keys.push({ combo, accelerator });
    }
  }
  return [...keys, CLOSE_REQUEST];
}

/** 入れ子の文書の中でも先に受ける 2 回押すキー（2 つ続けるキーの 1 つ目は Electron のキーの書き方。⌥ だけの 1 つ目もメインが比べられる） */
export function appMenuSequenceKeys(entries: readonly KeyEntry[], overrides: KeyOverrides): AppMenuSequenceKeys {
  const { firstSteps, taps } = sequenceKeysOf(entries, overrides);
  return { firstSteps: [...new Set(firstSteps.flatMap((step) => acceleratorOf(step) ?? []))], taps };
}

/** メインから届いた項目を走らせる（項目の run か、キーの登録の一覧のコマンドの run） */
export function runAppMenuItem(id: string): void {
  const item = appMenuItems.items().find((i) => i.id === id);
  if (item?.run) item.run();
  else runCommand(id);
}

/** 入れ子の文書を入れる要素（別の世界の要素もあるので instanceof で見ない） */
const FRAME_TAGS = new Set(["IFRAME", "FRAME", "WEBVIEW", "EMBED", "OBJECT"]);

/**
 * ピントのある入れ子の文書の、この文書の中の要素（iframe・webview など。ピントが入れ子の文書になければ null）。
 * 自分でキーを渡し直す枠（HtmlFrame）は除く（そこから戻ってきたのは画面が使わなかったキー）。ただし、その枠の中のさらに入れ子の文書なら、その枠を返す
 */
export function focusedForeignFrame(doc: Document = document): Element | null {
  const outer = doc.activeElement;
  if (!outer || !FRAME_TAGS.has(outer.tagName)) return null;
  if (!forwardsKeys(outer)) return outer;
  const inner = (outer as HTMLIFrameElement).contentDocument;
  return inner && focusedForeignFrame(inner) ? outer : null;
}

/**
 * メニューの隠した項目から戻ってきたキー（入れ子の文書が使わなかったキー）を、その文書の要素で押したキーとして画面に渡す
 * （どこでも効くキー・その場所のキーが効く）。閉じる頼みの Esc は、その文書を囲む開いたダイアログに閉じる頼みを出す（作ったキーの知らせでは
 * ダイアログが閉じないため。閉じる前の確かめ（cancel）は効く）。ピントが入れ子の文書になければ、画面が使わなかったキーなので何もしない
 */
export function receivePassedKey(combo: string, doc: Document = document): void {
  const frame = focusedForeignFrame(doc);
  if (!frame) return;
  if (combo === CLOSE_REQUEST.combo) frame.closest<HTMLDialogElement>("dialog[open]")?.requestClose();
  else redispatchKey(frame, keyInputOf(combo));
}

/**
 * 殻が 1 回（どのウィンドウも同じものを渡し、メインは同じ中身なら作り直さない）: 画面の操作の項目と戻すキーをメインに渡し、キーを変えたら渡し直す。
 * メインから届いた項目を走らせ、戻ってきたキーを渡す（メインはピントのあるウィンドウにだけ送る）。Mac のアプリの外では何もしない。やめるときは返り値を呼ぶ
 */
export function startAppMenu(): () => void {
  const api = window.kickoff?.appMenu;
  if (!api) return () => {};
  const send = () => {
    const entries = commands.items();
    const overrides = readKeyOverrides();
    const specs = appMenuSpecs(appMenuItems.items(), entries, overrides);
    api.setItems(specs, appMenuPassKeys(specs, entries, overrides), appMenuSequenceKeys(entries, overrides));
  };
  send();
  const offs = [
    subscribeKeyOverrides(send),
    api.onRun(runAppMenuItem),
    api.onPassedKey((combo) => receivePassedKey(combo)),
    // 2 つ目を待っている間は、入れ子の文書の中のキーもメインに先に受けてもらう
    pendingStep.subscribe(() => api.setKeyWait(pendingStep.get() !== null)),
    api.onSequenceKey((key) => runSequenceKey(key, commandContext())),
    api.onDoubleTap((mod) => runDoubleTap(mod, commandContext())),
  ];
  return () => {
    for (const off of offs) off();
  };
}
