import assert from "node:assert/strict";
import { test } from "vitest";
import { DRAWIO_EDITOR_BASE, DRAWIO_EDITOR_HTML, DRAWIO_EDITOR_SCRIPT, DRAWIO_EXPORT_MESSAGE, DRAWIO_SAVED_MESSAGE, drawioEditorCsp, drawioEditorEvent, drawioEditorUrl, drawioLoadMessage, drawioReplaceMessage, isDrawioFile, isDrawioXml } from "./drawioEditor";

test("isDrawioFile: .drawio・.dio（大文字も）だけ。書き出した .drawio.svg・.drawio.png や拡張子だけの名前は違う", () => {
  for (const path of ["図.drawio", "a/b/構成.DIO", "x.Drawio"]) assert.equal(isDrawioFile(path), true, path);
  for (const path of ["図.drawio.svg", "図.drawio.png", ".drawio", "drawio", "a.drawio/b.txt", "a.xml"]) assert.equal(isDrawioFile(path), false, path);
});

test("isDrawioXml: 根が mxfile か mxGraphModel の XML（宣言・コメント・BOM の後ろでも）と空だけを編集画面で開ける", () => {
  for (const ok of ["", "  \n", "<mxfile host=\"x\"><diagram/></mxfile>", "<mxGraphModel><root/></mxGraphModel>", "\uFEFF<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!-- c -->\n<mxfile/>", "<!DOCTYPE mxfile>\n<mxfile>"]) {
    assert.equal(isDrawioXml(ok), true, ok);
  }
  for (const bad of ["<svg/>", "<mxfiles/>", "図です", "{\"a\":1}", "<html><mxfile/></html>"]) assert.equal(isDrawioXml(bad), false, bad);
});

test("drawioEditorEvent: 編集画面の JSON の知らせを決まった形のときだけ読み、autosave は change にする（xml が文字でない・知らない知らせ・壊れた JSON は null）", () => {
  assert.deepEqual(drawioEditorEvent('{"event":"init"}'), { type: "init" });
  assert.deepEqual(drawioEditorEvent('{"event":"load","xml":"<mxfile/>"}'), { type: "load" });
  assert.deepEqual(drawioEditorEvent('{"event":"autosave","xml":"<mxfile/>"}'), { type: "change", xml: "<mxfile/>" });
  assert.deepEqual(drawioEditorEvent('{"event":"save","xml":"<mxfile/>","exit":false}'), { type: "save", xml: "<mxfile/>" });
  assert.deepEqual(drawioEditorEvent('{"event":"kickoff-replace","ok":true}'), { type: "replaced", ok: true, xml: null });
  assert.deepEqual(drawioEditorEvent('{"event":"kickoff-replace","ok":true,"xml":"<mxfile/>"}'), { type: "replaced", ok: true, xml: "<mxfile/>" });
  assert.deepEqual(drawioEditorEvent('{"event":"kickoff-replace","ok":"yes","xml":"<mxfile/>"}'), { type: "replaced", ok: false, xml: null });
  assert.deepEqual(drawioEditorEvent('{"event":"kickoff-export","xml":"<mxfile/>"}'), { type: "exported", xml: "<mxfile/>" });
  assert.deepEqual(drawioEditorEvent('{"event":"kickoff-export","xml":null}'), { type: "exported", xml: null });
  for (const bad of ['{"event":"save"}', '{"event":"autosave","xml":1}', '{"event":"exit"}', '{"event":"merge"}', "null", "{", "", '"init"']) assert.equal(drawioEditorEvent(bad), null, bad);
  // proto=json の知らせは文字だけ（オブジェクトのまま届いたものは別の送り主）
  assert.equal(drawioEditorEvent({ event: "init" }), null);
});

test("drawioLoadMessage: 図を読み込ませる頼みは、直すときだけ autosave を受け、保存・終わるのボタンを出さない", () => {
  assert.deepEqual(JSON.parse(drawioLoadMessage({ xml: "<mxfile/>", dark: true, readOnly: false })), {
    action: "load",
    xml: "<mxfile/>",
    dark: true,
    readOnly: false,
    autosave: 1,
    saveAndExit: "0",
    noSaveBtn: "1",
    noExitBtn: "1",
  });
  const readOnly = JSON.parse(drawioLoadMessage({ xml: "", dark: false, readOnly: true }));
  assert.equal(readOnly.readOnly, true);
  assert.equal(readOnly.autosave, 0);
  assert.deepEqual(JSON.parse(DRAWIO_SAVED_MESSAGE), { action: "status", modified: false });
});

test("drawioReplaceMessage: 差し替えの頼みは枠の中のスクリプトが先に見分ける頭（{\"kickoff\":）で始まり、中身をそのまま渡す", () => {
  const message = drawioReplaceMessage('<mxfile><diagram id="a"/></mxfile>');
  assert.ok(message.startsWith('{"kickoff":'));
  assert.deepEqual(JSON.parse(message), { kickoff: "replace", xml: '<mxfile><diagram id="a"/></mxfile>' });
  assert.ok(DRAWIO_EDITOR_SCRIPT.includes(`startsWith('{"kickoff":')`) && DRAWIO_EDITOR_SCRIPT.includes('"kickoff-replace"'));
  // 書き出しの頼みも同じ頭で、枠の中のスクリプトが答える
  assert.ok(DRAWIO_EXPORT_MESSAGE.startsWith('{"kickoff":'));
  assert.deepEqual(JSON.parse(DRAWIO_EXPORT_MESSAGE), { kickoff: "export" });
  assert.ok(DRAWIO_EDITOR_SCRIPT.includes('"kickoff-export"'));
});

test("drawioEditorCsp: 読み込みと通信は本体の出どころの編集画面の部品の下と data:・blob: だけで、'self' も外も許さない", () => {
  const csp = drawioEditorCsp("abc", "http://127.0.0.1:4318");
  const base = `http://127.0.0.1:4318${DRAWIO_EDITOR_BASE}`;
  assert.match(csp, /^default-src 'none'; /);
  assert.ok(csp.includes(`script-src 'sha256-abc' ${base};`));
  assert.ok(csp.includes(`connect-src ${base} data: blob:;`));
  assert.ok(csp.includes("frame-src 'none'") && csp.includes("form-action 'none'") && csp.includes("base-uri 'none'"));
  assert.ok(!csp.includes("'self'") && !csp.includes("https:") && !csp.includes("*"));
});

test("編集画面のページ: 起動のスクリプトをページに埋め、通信なし・日本語・プラグインなしの起動の値と、暗い見た目・見るだけ（操作の行なし）を URL で選べる", () => {
  assert.ok(DRAWIO_EDITOR_HTML.includes(`<script>${DRAWIO_EDITOR_SCRIPT}</script>`));
  for (const p of ['"embed":"1"', '"proto":"json"', '"lang":"ja"', '"offline":"1"', '"stealth":"1"', '"plugins":"0"', '"math":"0"']) assert.ok(DRAWIO_EDITOR_SCRIPT.includes(p), p);
  assert.ok(DRAWIO_EDITOR_SCRIPT.includes('"compressXml":false'));
  assert.ok(DRAWIO_EDITOR_SCRIPT.includes('if (query.get("view") === "1") Object.assign(params, {"chrome":"0","noExport":"1","noPrint":"1"})'));
  // 見るだけの表示の操作の行は狭い欄に入るよう、印を付けて小さくする
  assert.ok(DRAWIO_EDITOR_SCRIPT.includes('classList.add("kickoff-viewer-bar")'));
  assert.ok(DRAWIO_EDITOR_HTML.includes(".kickoff-viewer-bar img{width:22px!important}"));
  assert.equal(drawioEditorUrl(true, true), `${DRAWIO_EDITOR_BASE}?dark=1`);
  assert.equal(drawioEditorUrl(false, true), `${DRAWIO_EDITOR_BASE}?dark=0`);
  assert.equal(drawioEditorUrl(false, false), `${DRAWIO_EDITOR_BASE}?dark=0&view=1`);
});
