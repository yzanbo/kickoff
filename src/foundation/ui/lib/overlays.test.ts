import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { insideOverlays, popoverTarget, stubOverlays } from "@/foundation/ui/testing/overlays";
import {
  behindModal,
  dialogOpen,
  fromInnerOverlay,
  inPopover,
  insideAbove,
  insideLayer,
  isTopLayer,
  layersHolding,
  layerTakesKey,
  nextModalOrder,
  openLayer,
  openModal,
  overlayOpen,
  revealPage,
  topModal,
  type Layer,
  type Modal,
} from "./overlays";

/** テストの要素（contains は、自分と中に入れた要素に当たる） */
function box(...inside: HTMLElement[]): HTMLElement {
  const el = { contains: (target: Element | null): boolean => target === el || inside.some((child) => child.contains(target)), checkVisibility: () => true };
  return el as unknown as HTMLElement;
}

/** テストの間だけ、渡したダイアログだけが開いている画面にする（層は開いたときにも、開いているダイアログを読む） */
const showDialogs = (...dialogs: HTMLElement[]) => void vi.stubGlobal("document", { querySelectorAll: () => dialogs });

test("dialogOpen・overlayOpen: ダイアログはどちらも、メニューは overlayOpen だけが見る", () => {
  stubOverlays();
  assert.deepEqual([dialogOpen(), overlayOpen()], [false, false]);
  stubOverlays("dialog[open]");
  assert.deepEqual([dialogOpen(), overlayOpen()], [true, true]);
  stubOverlays("[role=menu]");
  assert.deepEqual([dialogOpen(), overlayOpen()], [false, true]);
});

test("dialogOpen・overlayOpen: 画面ごと隠れて要素だけが残っているものは、開いていると数えない", () => {
  vi.stubGlobal("document", { querySelectorAll: () => [{ checkVisibility: () => false }] });
  assert.deepEqual([dialogOpen(), overlayOpen()], [false, false]);
});

test("fromInnerOverlay: 受けた要素の中に描いた重なりから届いたか（同じ重なりの中・重なりのない所どうしは違う）", () => {
  const [dialog, popover] = [{ layer: "dialog" }, { layer: "[popover]" }] as const;
  const [page, inDialog, inPopoverOfDialog, inPopoverOfPage] = [insideOverlays(), insideOverlays(dialog), insideOverlays(popover, dialog), insideOverlays(popover)];
  const from = (target: EventTarget, currentTarget: EventTarget) => [fromInnerOverlay({ target, currentTarget }), fromInnerOverlay({ target, currentTarget }, "dialog")];
  assert.deepEqual(from(page, page), [false, false]);
  assert.deepEqual(from(inDialog, inDialog), [false, false]);
  // 入力欄の中に描いた、画像を大きく見るダイアログ
  assert.deepEqual(from(inDialog, page), [true, true]);
  // ダイアログの中に描いたポップオーバー・画面に描いたポップオーバー（ダイアログだけを見分けるなら、外側と同じ所）
  assert.deepEqual(from(inPopoverOfDialog, inDialog), [true, false]);
  assert.deepEqual(from(inPopoverOfPage, page), [true, false]);
  // 要素のない知らせ（window の受け手・テスト）
  assert.equal(fromInnerOverlay({}), false);
  assert.equal(fromInnerOverlay({ target: null, currentTarget: {} as EventTarget }), false);
});

/** テストのダイアログ（shown に、出している間だけ下から重なる順で名前を並べる。inside は、ダイアログの中の要素） */
function modalStack() {
  const shown: string[] = [];
  const dialog = (name: string, ...inside: HTMLElement[]) => {
    const el = {
      contains: (target: Element | null): boolean => target === (el as unknown) || inside.some((child) => child.contains(target)),
      checkVisibility: () => true,
      open: false,
      showModal: () => (shown.push(name), (el.open = true)),
      close: () => (shown.splice(shown.indexOf(name), 1), (el.open = false)),
    };
    return el as unknown as HTMLDialogElement;
  };
  return { shown, dialog };
}

const modalOf = (closesOutside = true): Modal => ({ order: nextModalOrder(), focusTarget: () => null, closesOutside: () => closesOutside });

/** ピントを置かれると、focused に名前を足すテストの要素 */
const spot = (name: string, focused: string[]) => ({ focus: () => void focused.push(name) }) as unknown as HTMLElement;

test("openModal: 隠れていた画面が戻り、中のダイアログが先に出ても、初めに開いた順に重ね直し、いちばん上のものにピントを置く", () => {
  const { shown, dialog } = modalStack();
  const focused: string[] = [];
  const names = ["外", "中", "さらに中"];
  const dialogs = names.map((name) => ({ el: dialog(name), modal: { ...modalOf(), focusTarget: () => spot(name, focused) } }));
  for (const { el, modal } of dialogs) onTestFinished(openModal(el, modal));
  assert.deepEqual(shown, names);
  assert.equal(topModal(), dialogs[2].el);
  // 画面が隠れて引っ込め、戻ったときは中のものから出る（effect は子が先）
  for (const { el } of dialogs) el.close();
  for (const { el, modal } of [...dialogs].reverse()) onTestFinished(openModal(el, modal));
  assert.deepEqual(shown, names);
  assert.equal(topModal(), dialogs[2].el);
  assert.equal(focused.at(-1), "さらに中");
});

test("openModal: ピントを置く所は、出す前に決める（出すと、ブラウザが中の最初の押せる所へピントを移し、最後にピントのあった所が替わる）", () => {
  const { dialog } = modalStack();
  const focused: string[] = [];
  let last: string | null = null;
  const el = dialog("接続");
  const show = el.showModal;
  el.showModal = () => (show(), void (last = "閉じるボタン"));
  const modal = { ...modalOf(), focusTarget: () => (last === null ? null : spot(last, focused)) };
  onTestFinished(openModal(el, modal));
  // 決まっていなければ、ブラウザが置いた所のまま
  assert.deepEqual(focused, []);
  // 名前の欄へ移ったあとで、画面が隠れて戻った
  last = "名前の欄";
  el.close();
  onTestFinished(openModal(el, modal));
  assert.deepEqual(focused, ["名前の欄"]);
});

test("topModal: 閉じたもの・外したものは数えない（どれも出していなければ null）", () => {
  const { dialog } = modalStack();
  const [settings, confirm] = [dialog("設定"), dialog("確かめ")];
  assert.equal(topModal(), null);
  const forgetSettings = openModal(settings, modalOf());
  const forgetConfirm = openModal(confirm, modalOf());
  assert.equal(topModal(), confirm);
  // 閉じて、部品がまだ残っている
  confirm.close();
  assert.equal(topModal(), settings);
  forgetConfirm();
  forgetSettings();
  assert.equal(topModal(), null);
});

test("behindModal: いちばん上のダイアログの外にあるものは後ろ（下のダイアログの中も）。ダイアログがなければ、どこも後ろではない", () => {
  const { dialog } = modalStack();
  const [chat, image, search] = [box(), box(), box()];
  const [viewer, palette] = [dialog("画像", image), dialog("⌘K", search)];
  assert.equal(behindModal(chat), false);
  const forgetViewer = openModal(viewer, modalOf());
  assert.deepEqual([chat, image].map(behindModal), [true, false]);
  const forgetPalette = openModal(palette, modalOf());
  assert.deepEqual([chat, image, search].map(behindModal), [true, true, false]);
  forgetPalette();
  assert.deepEqual([chat, image].map(behindModal), [true, false]);
  forgetViewer();
  assert.equal(behindModal(chat), false);
});

test("inPopover: 押した所がポップオーバーの中か（押した所がない・要素でない（window など）なら外）", () => {
  assert.equal(inPopover(popoverTarget(true)), true);
  assert.equal(inPopover(popoverTarget(false)), false);
  assert.equal(inPopover(null), false);
  assert.equal(inPopover(undefined), false);
  assert.equal(inPopover({} as EventTarget), false);
});

test("isTopLayer: いちばん上は、最後に開いた層だけ（閉じたら、その前に開いた層に戻る）", () => {
  showDialogs();
  const popover: Layer = () => [box()];
  const menu: Layer = () => [box()];
  assert.equal(isTopLayer(popover), false);
  const closePopover = openLayer(popover);
  assert.equal(isTopLayer(popover), true);
  const closeMenu = openLayer(menu);
  assert.deepEqual([isTopLayer(popover), isTopLayer(menu)], [false, true]);
  closeMenu();
  assert.deepEqual([isTopLayer(popover), isTopLayer(menu)], [true, false]);
  closePopover();
  assert.equal(isTopLayer(popover), false);
});

test("isTopLayer: 層のあとに開いたダイアログ（⌘K など）は層より上、層より先に開いていたダイアログは下（何枚あっても、並べて置いた順によらない）", () => {
  const [settings, palette] = [box(), box()];
  const popover: Layer = () => [box()];
  showDialogs();
  onTestFinished(openLayer(popover));
  showDialogs(palette);
  assert.equal(isTopLayer(popover), false);
  showDialogs();
  assert.equal(isTopLayer(popover), true);
  // 設定の上に ⌘K を出し、⌘K の中からメニューを開いた（⌘K は、文書の中では設定の前にある）
  const menu: Layer = () => [box()];
  showDialogs(palette, settings);
  onTestFinished(openLayer(menu));
  assert.equal(isTopLayer(menu), true);
  // メニューを開いたまま、もう 1 つダイアログが出た
  showDialogs(palette, box(), settings);
  assert.equal(isTopLayer(menu), false);
});

test("layerTakesKey: 層が開いていれば、いちばん上の層が閉じるキーを受ける（後ろの画面へ渡すと言っている間は受けない）", () => {
  showDialogs();
  assert.equal(layerTakesKey(), false);
  let yields = false;
  onTestFinished(openLayer(() => [box()], { yieldsKey: () => yields }));
  assert.equal(layerTakesKey(), true);
  yields = true;
  assert.equal(layerTakesKey(), false);
  // その上に開いたメニューが受ける
  const closeMenu = openLayer(() => [box()]);
  assert.equal(layerTakesKey(), true);
  closeMenu();
  assert.equal(layerTakesKey(), false);
});

test("insideLayer: 層の要素（箱・開いたボタン）のどれかの中か（まだ描いていない要素は除く）", () => {
  const [item, button] = [box(), box()];
  const layer: Layer = () => [null, box(item), button];
  assert.deepEqual([insideLayer(layer, item), insideLayer(layer, button), insideLayer(layer, box())], [true, true, false]);
});

test("insideAbove: 後から開いた層の中だけ（自分と、先に開いた層の中は含まない）", () => {
  showDialogs();
  const [first, second, third] = [box(), box(), box()];
  const layers: Layer[] = [() => [first], () => [null, second], () => [third]];
  for (const layer of layers) onTestFinished(openLayer(layer));
  const inside = (target: HTMLElement) => insideAbove(layers[1], target);
  assert.deepEqual([inside(first), inside(second), inside(third)], [false, false, true]);
  assert.equal(insideAbove(layers[0], second), true);
});

test("insideAbove: 後から開いた層と、後から開いたダイアログの中だけ（層を開いたときにもう開いていたダイアログの中は含まない）", () => {
  const [inSettings, inPalette, inMenu, inPopoverBox] = [box(), box(), box(), box()];
  const [settings, palette] = [box(inSettings), box(inPalette)];
  const popover: Layer = () => [box(inPopoverBox)];
  showDialogs(settings);
  onTestFinished(openLayer(popover));
  const above = () => [inSettings, inPopoverBox, inPalette, inMenu].map((target) => insideAbove(popover, target));
  assert.deepEqual(above(), [false, false, false, false]);
  showDialogs(palette, settings);
  onTestFinished(openLayer(() => [box(inMenu)]));
  assert.deepEqual(above(), [false, false, true, true]);
});

test("layersHolding: 押した所を含む層の要素を、後から開いた層から順に返す（まだ描いていない要素は除く）", () => {
  showDialogs();
  const item = box();
  const button = box(item);
  const popover = box(button);
  const menu = box();
  onTestFinished(openLayer(() => [popover, null]));
  onTestFinished(openLayer(() => [menu, button]));
  assert.deepEqual(layersHolding(item), [[menu, button], [popover]]);
  assert.deepEqual(layersHolding(popover), [[popover]]);
  assert.deepEqual(layersHolding(box()), []);
});

/** 出しているダイアログが、そのまま「開いているダイアログ」として読める画面（層は、開いたときの下のダイアログを覚える） */
function overlayStage() {
  const { shown, dialog } = modalStack();
  const opened: HTMLDialogElement[] = [];
  vi.stubGlobal("document", { querySelectorAll: () => opened.filter((el) => el.open) });
  return {
    shown,
    openDialog(name: string, closesOutside = true) {
      const el = dialog(name);
      opened.push(el);
      onTestFinished(openModal(el, modalOf(closesOutside)));
      return el;
    },
    openPopover(name: string) {
      shown.push(name);
      const close = openLayer(() => [box()], { dismiss: () => void shown.splice(shown.indexOf(name), 1) });
      onTestFinished(close);
    },
  };
}

test("revealPage: 外側を押すと閉じるダイアログ・ポップオーバーを、重なっている順によらず全部閉じる", () => {
  const { shown, openDialog, openPopover } = overlayStage();
  openPopover("絞り込み");
  openDialog("設定");
  openPopover("設定の中のメニュー");
  openDialog("⌘K");
  assert.deepEqual(shown, ["絞り込み", "設定", "設定の中のメニュー", "⌘K"]);
  revealPage();
  assert.deepEqual(shown, []);
  // 何も開いていなければ、何もしない
  revealPage();
  assert.deepEqual(shown, []);
});

test("revealPage: 書きかけを持つダイアログ（外側を押しても閉じない）に当たったら、それと、その下は残す", () => {
  const { shown, openDialog, openPopover } = overlayStage();
  openPopover("絞り込み");
  openDialog("設定");
  openDialog("新しいプロジェクト", false);
  openPopover("中のメニュー");
  openDialog("確かめ");
  revealPage();
  assert.deepEqual(shown, ["絞り込み", "設定", "新しいプロジェクト"]);
});

test("revealPage: 閉じ終えたもの（部品がまだ残っている）は、もう一度閉じない", () => {
  const { shown, openDialog } = overlayStage();
  openDialog("設定");
  const palette = openDialog("⌘K");
  palette.close();
  revealPage();
  assert.deepEqual(shown, []);
});
