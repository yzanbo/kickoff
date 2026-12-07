// draw.io の編集画面（jgraph/drawio の webapp を要るファイルだけに絞って同梱したもの。src/foundation/ui/kit/drawio/vendor/webapp）を動かす閉じた枠のページと、
// 画面とのやり取りの形（ノートとファイルのタブの draw.io の図。コアが DRAWIO_EDITOR_BASE の下で配る）。
// 編集画面は数百のファイル（スクリプト・CSS・CSS が相対パスで読む画像・XHR で読む言葉の束）から成り、Mermaid や Word の枠のように
// 部品を文字で渡して Blob で読む形にできないので、コアが配るファイルを枠の中から読ませる。守りは次のとおり:
// - 枠は sandbox="allow-scripts" だけ（allow-same-origin なし = 画面と別の不透明な出どころ。Kickoff の画面の DOM・localStorage・Cookie に触れない）。
// - CSP は、スクリプト・CSS・画像・フォント・通信のどれも「本体の出どころの DRAWIO_EDITOR_BASE の下」だけ（パスまで書く。'self' は使わない:
//   不透明な出どころでの扱いがブラウザで違い、/api まで読めてしまうため）。外のサイト（図形・雛形・フォント・計測・更新の確かめ）へは何も読めない。
//   CSP のパスの決まりはリダイレクトの先では外れるが、配るルート（コアの drawioEditorPage.ts）はリダイレクトを返さない。
// - 外へつながる機能は、起動の前に決める値（urlParams・DRAWIO_CONFIG）で止める（offline・stealth・プラグイン・数式・雛形・クラウドの保存先）。
// - リンクはどこへも移らせない（図の中のリンク・新しいウィンドウ・フォームの送信）。枠の移動はメインの守り（frameNavigationAllowed）でも止まる。

import { isolatedFrameCsp } from "./isolatedFrame";
import { extensionOf } from "./path";

/** draw.io の図のファイルの拡張子（小文字・「.」なし）。図を書き出した .drawio.svg・.drawio.png はふつうの画像として見せる */
export const DRAWIO_EXTENSIONS = ["drawio", "dio"] as const;

/** draw.io の図のファイルか（拡張子の大文字・小文字は問わない） */
export function isDrawioFile(path: string): boolean {
  const ext = extensionOf(path);
  return ext !== null && (DRAWIO_EXTENSIONS as readonly string[]).includes(ext);
}

/**
 * 編集画面で開ける中身か（根が mxfile か mxGraphModel の XML。空は作ったばかりの図として開く）。違う中身を編集画面に渡すと、
 * 開けずに空の図になり、そのまま保存すると元の中身を消すので、渡す前に断る（XML として正しいかまでは見ない。それは編集画面が知らせる）
 */
export function isDrawioXml(text: string): boolean {
  const body = text
    .replace(/^\uFEFF/, "")
    .replace(/^\s*<\?xml[^>]*\?>/, "")
    .replace(/^(\s*<!--[\s\S]*?-->)*/, "")
    .replace(/^\s*<!DOCTYPE[^>]*>/i, "")
    .trimStart();
  return body === "" || /^<(mxfile|mxGraphModel)[\s>/]/.test(body);
}

/** 同梱した draw.io の版（scripts/vendor-drawio.mjs の PINNED.tag と同じ。配る場所に入れ、版を上げたら場所ごと変わるようにする） */
export const DRAWIO_VERSION = "32.8.0";

/**
 * 同梱した編集画面のファイルの置き場（アプリの根からの相対。開発版はリポジトリ、製品版は app.asar の中の同じ場所。electron-builder.yml の files に入れる）。
 * コアは中身を読まず、決まった種類のファイルを配るだけ
 */
export const DRAWIO_EDITOR_FILES = "src/foundation/ui/kit/drawio/vendor/webapp";

/** 編集画面のファイルを配る場所（末尾の「/」まで。ページはこの場所そのもの、部品はこの下。コアの認証の外。開発版は Vite がコアへ回す） */
export const DRAWIO_EDITOR_BASE = `/drawio-editor/${DRAWIO_VERSION}/`;

/** 枠に読み込ませる URL（暗い見た目は起動の前に決めるので、クエリで渡す。中のスクリプトは dark=1 かだけを見る） */
export const drawioEditorUrl = (dark: boolean): string => `${DRAWIO_EDITOR_BASE}?dark=${dark ? 1 : 0}`;

/**
 * 起動の前に決める draw.io の URL のパラメーター（編集画面は location.search でなく、ここで作った urlParams を読む）。
 * embed・proto=json: 親の画面と JSON の postMessage でやり取りする。offline・stealth: クラウドの保存先・外のサービスを出さない。
 * plugins・math: プラグインと数式（外から読む）を出さない。saveAndExit・noSaveBtn・noExitBtn: 保存と閉じるのボタンを出さない（保存は Kickoff の見出しと ⌘S）。
 * modified=0: 未保存の文を draw.io の帯に出さない（Kickoff の見出しに出す）。lang: 日本語。splash: 最初の案内を出さない
 */
const URL_PARAMS: Readonly<Record<string, string>> = {
  embed: "1",
  proto: "json",
  lang: "ja",
  offline: "1",
  stealth: "1",
  plugins: "0",
  math: "0",
  saveAndExit: "0",
  noSaveBtn: "1",
  noExitBtn: "1",
  modified: "0",
  splash: "0",
  pv: "0",
  spin: "1",
};

/**
 * draw.io の設定（Editor.configure）。compressXml: 縮めないそのままの XML で返させる（差分が読みやすく、AI も直しやすい）。
 * 雛形・数式の入口は出さない（同梱していない）
 */
const DRAWIO_CONFIG = { compressXml: false, enabledTemplateSections: [], customTemplates: [], showStartScreen: false };

/**
 * 枠のページの中のスクリプト（ページに 1 つだけの書いたままのスクリプト。CSP はこの文字のハッシュだけを許す）。
 * 編集画面のスクリプトより先に流れ、起動の値を決め、外へ出る道（新しいウィンドウ・リンク・フォーム）を閉じる。
 * draw.io の起動の補助（bootstrap.js の mxscript・mxinclude・mxmeta）はここで作る（bootstrap.js は置き場所の振り分け・計測を含むので読まない）。
 * 部品を読み終えたら（window の load）、外のサービスの場所を消し（draw.io の PostConfig.js と同じ）、図のリンクを開かないようにしてから起動する
 */
export const DRAWIO_EDITOR_SCRIPT = `(() => {
  const params = ${JSON.stringify(URL_PARAMS)};
  params.dark = new URLSearchParams(location.search).get("dark") === "1" ? "1" : "0";
  window.urlParams = params;
  window.mxIsElectron = false;
  window.DRAWIO_PUBLIC_BUILD = true;
  window.EXPORT_URL = null;
  window.DRAWIO_CONFIG = ${JSON.stringify(DRAWIO_CONFIG)};
  window.mxscript = (src, onLoad, id, dataAppKey, noWrite, onError) => {
    const s = document.createElement("script");
    s.src = src;
    if (id) s.id = id;
    if (onLoad) s.onload = () => onLoad();
    if (onError) s.onerror = (e) => onError("Failed to load " + src, e);
    document.head.append(s);
  };
  window.mxinclude = (src) => window.mxscript(src);
  window.mxmeta = (name, content, httpEquiv) => {
    const m = document.createElement("meta");
    if (name) m.setAttribute("name", name);
    if (httpEquiv) m.setAttribute("http-equiv", httpEquiv);
    m.setAttribute("content", content);
    document.head.prepend(m);
  };
  window.open = () => null;
  addEventListener("click", (e) => {
    const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
    if (a && !(a.getAttribute("href") || "").startsWith("#")) e.preventDefault();
  }, true);
  addEventListener("submit", (e) => e.preventDefault(), true);
  addEventListener("load", () => {
    window.ICONSEARCH_PATH = null;
    window.ICON_SERVICE_PATH = null;
    if (window.Graph) Graph.prototype.openLink = () => null;
    if (window.mxStencilRegistry) mxStencilRegistry.allowEval = false;
    App.main();
  });
})();`;

/**
 * 枠のページの全体（相対パスは DRAWIO_EDITOR_BASE を根に解く）。文書の中のリンクの宛先の名前を先に引かせない
 * （DNS の先読みは CSP で止まらず、開いたことが外に漏れるため）
 */
export const DRAWIO_EDITOR_HTML = [
  '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="x-dns-prefetch-control" content="off">',
  '<link rel="stylesheet" href="styles/grapheditor.css">',
  // ページの帯の右端の draw.io のリポジトリへのリンク（外のページ。押しても開かないので出さない）
  '<style>a[href^="https://github.com/jgraph/"]{display:none!important}</style>',
  `<script>${DRAWIO_EDITOR_SCRIPT}</script>`,
  // 編集画面の本体（図形の束 shapes・全図形の束 stencils・拡張 extensions は、起動の途中で本体が自分で読む）
  '<script src="js/app.min.js"></script>',
  '</head><body class="geEditor"></body></html>',
].join("");

/**
 * 枠のページの CSP。scriptHash は DRAWIO_EDITOR_SCRIPT の SHA-256 の base64、origin は本体の出どころ（頼みの URL の出どころ。開発版は Vite の）。
 * 読めるのは origin の DRAWIO_EDITOR_BASE の下と、枠の中で作った data:・blob: だけ。スタイルは部品が書く style（インライン）も許す
 */
export function drawioEditorCsp(scriptHash: string, origin: string): string {
  const base = `${origin}${DRAWIO_EDITOR_BASE}`;
  return isolatedFrameCsp({
    script: [`'sha256-${scriptHash}'`, base],
    style: ["'unsafe-inline'", base],
    img: [base, "data:", "blob:"],
    font: [base, "data:", "blob:"],
    connect: [base, "data:", "blob:"],
  });
}

/** 編集画面から届く知らせ（形を確かめたもの。init = 起動した / load = 図を読み込んだ / change = 直した（autosave） / save = 保存の頼み（⌘S）） */
export type DrawioEditorEvent = { type: "init" } | { type: "load" } | { type: "change"; xml: string } | { type: "save"; xml: string };

/**
 * 編集画面から届いた postMessage の中身（proto=json の JSON の文字）を、決まった形のときだけ読む（送り主のウィンドウの確かめは受ける側。
 * ほかの形・知らない知らせは null。中身は信頼しない）
 */
export function drawioEditorEvent(data: unknown): DrawioEditorEvent | null {
  if (typeof data !== "string") return null;
  let message: unknown;
  try {
    message = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof message !== "object" || message === null) return null;
  const m = message as Record<string, unknown>;
  switch (m.event) {
    case "init":
      return { type: "init" };
    case "load":
      return { type: "load" };
    case "autosave":
      return typeof m.xml === "string" ? { type: "change", xml: m.xml } : null;
    case "save":
      return typeof m.xml === "string" ? { type: "save", xml: m.xml } : null;
    default:
      return null;
  }
}

/**
 * 図を読み込ませる頼み（JSON の文字）。readOnly は見るだけ（draw.io の「表示 > 読み取り専用」。直した知らせ autosave も受けない）。
 * 空の中身は空の図として開く（作ったばかりの .drawio）。図の名前は渡さない（Kickoff の見出しに出ていて、draw.io の帯に出すとメニューに重なるため）
 */
export function drawioLoadMessage({ xml, dark, readOnly }: { xml: string; dark: boolean; readOnly: boolean }): string {
  return JSON.stringify({ action: "load", xml, dark, readOnly, autosave: readOnly ? 0 : 1, saveAndExit: "0", noSaveBtn: "1", noExitBtn: "1" });
}

/** 保存できた（または書きかけを捨てた）ことを編集画面に伝える頼み（draw.io の「変更あり」の印を下ろす） */
export const DRAWIO_SAVED_MESSAGE = JSON.stringify({ action: "status", modified: false });

/** 新しい空の図（ノートの「新しく作る」の draw.io の図。draw.io が空の図を保存したときと同じ形の、縮めない XML） */
export const NEW_DRAWIO_DIAGRAM = `<mxfile>
  <diagram name="ページ1" id="page-1">
    <mxGraphModel grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="827" pageHeight="1169" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
`;
