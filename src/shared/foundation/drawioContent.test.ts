import { test } from "vitest";
import assert from "node:assert/strict";
import { sameDrawioContent } from "./drawioContent";

const page = (model: string, x = 80) =>
  `<mxfile host="localhost" pages="1">\n  <diagram name="ページ1" id="p1">\n    <mxGraphModel ${model}>\n      <root>\n        <mxCell id="0" />\n        <mxCell id="1" parent="0" />\n        <mxCell id="a" parent="1" style="rounded=1;" value="箱" vertex="1">\n          <mxGeometry height="60" width="160" x="${x}" y="80" as="geometry" />\n        </mxCell>\n      </root>\n    </mxGraphModel>\n  </diagram>\n</mxfile>\n`;

test("sameDrawioContent: 見ていた位置（mxGraphModel の dx・dy）だけの違いは同じ図とみなす", () => {
  const a = page('dx="633" dy="384" grid="1" gridSize="10" page="1"');
  assert.equal(sameDrawioContent(a, a), true);
  assert.equal(sameDrawioContent(a, page('dx="120" dy="-40" grid="1" gridSize="10" page="1"')), true);
  assert.equal(sameDrawioContent(a, page('grid="1" gridSize="10" page="1"')), true);
});

test("sameDrawioContent: ページの設定の属性の並びだけの違いは同じ図とみなす（開いていないページは draw.io が違う順に書く）", () => {
  assert.equal(sameDrawioContent(page('grid="1" page="1" gridSize="10"'), page('dx="10" dy="20" grid="1" gridSize="10" page="1"')), true);
  assert.equal(sameDrawioContent(page('grid="1" page="1" gridSize="10"'), page('grid="1" page="0" gridSize="10"')), false);
});

test("sameDrawioContent: 図形・設定・ほかのタグの dx が違えば別の図", () => {
  const a = page('dx="633" dy="384" grid="1" gridSize="10" page="1"');
  assert.equal(sameDrawioContent(a, page('dx="633" dy="384" grid="1" gridSize="10" page="1"', 160)), false);
  assert.equal(sameDrawioContent(a, page('dx="633" dy="384" grid="0" gridSize="10" page="1"')), false);
  // 図形の中の dx（矢印の位置などの属性）は中身なので比べる
  const withPoint = (dx: string) => a.replace('<mxCell id="1" parent="0" />', `<mxCell id="1" parent="0" /><mxPoint dx="${dx}" as="offset" />`);
  assert.equal(sameDrawioContent(withPoint("1"), withPoint("2")), false);
});
