import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { popoverTarget, stubOverlays } from "@/foundation/ui/testing/overlays";
import { dialogOpen, inPopover, insideAbove, insideLaterLayer, insideLayer, isTopLayer, layersHolding, layerTakesKey, openLayer, overlayOpen, type Layer } from "./overlays";

/** テストの要素（contains は、自分と中に入れた要素に当たる） */
function box(...inside: HTMLElement[]): HTMLElement {
  const el = { contains: (target: Node | null): boolean => target === el || inside.some((child) => child.contains(target)) };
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
  onTestFinished(openLayer(() => [box()], () => yields));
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

test("insideLaterLayer: 後から開いた層の中だけ（自分と、先に開いた層の中は含まない）", () => {
  showDialogs();
  const [first, second, third] = [box(), box(), box()];
  const layers: Layer[] = [() => [first], () => [null, second], () => [third]];
  for (const layer of layers) onTestFinished(openLayer(layer));
  const inside = (target: HTMLElement) => insideLaterLayer(layers[1], target);
  assert.deepEqual([inside(first), inside(second), inside(third)], [false, false, true]);
  assert.equal(insideLaterLayer(layers[0], second), true);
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
