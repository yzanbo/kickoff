import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { popoverTarget, stubOverlays } from "@/foundation/ui/testing/overlays";
import { dialogOpen, inPopover, insideLaterLayer, isTopLayer, layerOpen, layersHolding, openLayer, overlayOpen, type Layer } from "./overlays";

/** テストの要素（contains は、自分と中に入れた要素に当たる） */
function box(...inside: HTMLElement[]): HTMLElement {
  const el = { contains: (target: Node | null): boolean => target === el || inside.some((child) => child.contains(target)) };
  return el as unknown as HTMLElement;
}

/** テストの間だけ、渡したダイアログだけが開いている画面にする */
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
  assert.deepEqual([isTopLayer(popover), layerOpen()], [false, false]);
  const closePopover = openLayer(popover);
  assert.deepEqual([isTopLayer(popover), layerOpen()], [true, true]);
  const closeMenu = openLayer(menu);
  assert.deepEqual([isTopLayer(popover), isTopLayer(menu)], [false, true]);
  closeMenu();
  assert.deepEqual([isTopLayer(popover), isTopLayer(menu)], [true, false]);
  closePopover();
  assert.deepEqual([isTopLayer(popover), layerOpen()], [false, false]);
});

test("isTopLayer: 上に出したダイアログ（⌘K など）は裏の層より上、ダイアログの中から開いた層はダイアログより上", () => {
  const button = box();
  // 箱は body の直下に出し、開いたボタンも中とみなす（まだ描いていない要素は null）
  const popover: Layer = () => [box(), button, null];
  onTestFinished(openLayer(popover));
  showDialogs(box());
  assert.equal(isTopLayer(popover), false);
  showDialogs(box(button));
  assert.equal(isTopLayer(popover), true);
  // 開いたボタンのあるダイアログの上に、もう 1 つダイアログが出た
  showDialogs(box(button), box());
  assert.equal(isTopLayer(popover), false);
});

test("insideLaterLayer: 後から開いた層の中だけ（自分と、先に開いた層の中は含まない）", () => {
  const [first, second, third] = [box(), box(), box()];
  const layers: Layer[] = [() => [first], () => [null, second], () => [third]];
  for (const layer of layers) onTestFinished(openLayer(layer));
  const inside = (target: HTMLElement) => insideLaterLayer(layers[1], target);
  assert.deepEqual([inside(first), inside(second), inside(third)], [false, false, true]);
  assert.equal(insideLaterLayer(layers[0], second), true);
});

test("layersHolding: 押した所を含む層の要素を、後から開いた層から順に返す（まだ描いていない要素は除く）", () => {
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
