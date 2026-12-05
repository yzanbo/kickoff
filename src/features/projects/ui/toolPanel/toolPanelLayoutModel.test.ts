import { test } from "vitest";
import assert from "node:assert/strict";
import { isSidePosition, shownToolPanelPosition, toolBarFlow, toolPanelAxis, toolPanelPositionNote, toolPanelResizeEdge } from "./toolPanelLayoutModel";

test("狭いウィンドウでは、左右に置いていても下に出し、上下はそのまま出す", () => {
  assert.equal(shownToolPanelPosition("right", true), "bottom");
  assert.equal(shownToolPanelPosition("left", true), "bottom");
  assert.equal(shownToolPanelPosition("top", true), "top");
  assert.equal(shownToolPanelPosition("bottom", true), "bottom");
});

test("広いウィンドウでは、選んだ位置に出す", () => {
  for (const position of ["top", "bottom", "left", "right"] as const) assert.equal(shownToolPanelPosition(position, false), position);
});

test("左右は幅、上下は高さを変える", () => {
  assert.equal(isSidePosition("left"), true);
  assert.equal(isSidePosition("top"), false);
  assert.equal(toolPanelAxis("right"), "x");
  assert.equal(toolPanelAxis("left"), "x");
  assert.equal(toolPanelAxis("top"), "y");
  assert.equal(toolPanelAxis("bottom"), "y");
});

test("ツールバーのアイコンは、左右に置けば縦、上下に置けば横に並べる（ツールパネルの大きさを変える向きとは逆）", () => {
  assert.equal(toolBarFlow("right"), "y");
  assert.equal(toolBarFlow("left"), "y");
  assert.equal(toolBarFlow("top"), "x");
  assert.equal(toolBarFlow("bottom"), "x");
});

test("つまみはチャットパネルとの境目の端に置く", () => {
  assert.equal(toolPanelResizeEdge("right"), "start");
  assert.equal(toolPanelResizeEdge("bottom"), "start");
  assert.equal(toolPanelResizeEdge("left"), "end");
  assert.equal(toolPanelResizeEdge("top"), "end");
});

test("狭いので下に出しているときだけ、選んだ位置の項目に添える", () => {
  assert.equal(toolPanelPositionNote("right", "right", "bottom"), "狭いので下に表示中");
  assert.equal(toolPanelPositionNote("bottom", "right", "bottom"), null);
  assert.equal(toolPanelPositionNote("left", "left", "left"), null);
  assert.equal(toolPanelPositionNote("top", "left", "left"), null);
});
