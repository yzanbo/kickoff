import assert from "node:assert/strict";
import { test } from "vitest";
import { drawioImageRefs, drawioImageUrls } from "./drawioImages";

/** draw.io の縮めたページの形にする（URL の符号 → deflate → base64） */
async function compress(xml: string): Promise<string> {
  const stream = new Blob([encodeURIComponent(xml)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  return btoa(String.fromCharCode(...bytes));
}

const cell = (image: string) => `<mxCell id="2" style="shape=image;image=${image};aspect=fixed;" vertex="1"/>`;

test("drawioImageRefs: そのままのページと縮めたページの両方から img/lib の画像を拾う（空白・括弧・カンマの名前・先頭の / も。重なりは 1 つ）", async () => {
  const packed = await compress(`<mxGraphModel><root>${cell("img/lib/sap/SAP_BTP,_ABAP_environment.svg")}${cell("/img/lib/azure2/compute/Virtual_Machine.svg")}</root></mxGraphModel>`);
  const xml = [
    "<mxfile>",
    `<diagram id="a" name="1"><mxGraphModel><root>${cell("img/lib/allied_telesis/computer_and_terminals/Personal Computer Wireless.svg")}${cell("img/lib/azure2/compute/Virtual_Machine.svg")}</root></mxGraphModel></diagram>`,
    `<diagram id="b" name="2">${packed}</diagram>`,
    `<diagram id="c" name="壊れた">%%%</diagram>`,
    "</mxfile>",
  ].join("");
  assert.deepEqual(await drawioImageRefs(xml), [
    "img/lib/allied_telesis/computer_and_terminals/Personal Computer Wireless.svg",
    "img/lib/azure2/compute/Virtual_Machine.svg",
    "img/lib/sap/SAP_BTP,_ABAP_environment.svg",
  ]);
  // 画像の図形を使わない図・外の URL の画像は拾わない
  assert.deepEqual(await drawioImageRefs(`<mxGraphModel><root>${cell("https://evil.example/a.png")}</root></mxGraphModel>`), []);
});

test("drawioImageUrls: 束にあるものだけを data: の URL にする（SVG は UTF-8 の base64・PNG はそのまま。URL の符号で書いた名前も引く）", () => {
  const bundle = { "azure2/vm.svg": "<svg>あ</svg>", "clip_art/a b.png": "iVBORw0KGgo=" };
  const urls = drawioImageUrls(["img/lib/azure2/vm.svg", "img/lib/clip_art/a%20b.png", "img/lib/none.svg", "img/lib/%E0%A4%A.svg", "img/lib/constructor"], bundle);
  assert.deepEqual(urls, {
    "img/lib/azure2/vm.svg": `data:image/svg+xml;base64,${Buffer.from("<svg>あ</svg>", "utf8").toString("base64")}`,
    "img/lib/clip_art/a%20b.png": "data:image/png;base64,iVBORw0KGgo=",
  });
});
