import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "vitest";
import { THEME_BACKGROUNDS } from "@shared/foundation/theme/backgrounds";
import { THEME_FILLS, THEME_SURFACES } from "@shared/foundation/theme/surfaces";
import { storage as shellStorage } from "@/foundation/ui/storage/storage";
import { storage as sidebarStorage } from "@/features/sidebar/ui/storage";

// 起動直後の骨組み（public/boot.js と index.html の <style>）。
// public/ の中身は Vite がそのまま out/renderer に写すので、テストはここに置く

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const bootScript = read("./public/boot.js");
const indexHtml = read("./index.html");
const tokensCss = read("../../foundation/ui/styles/tokens.css");
const sidebarCss = read("../../features/sidebar/ui/Sidebar.css");
const sidebarBodyCss = read("../../features/sidebar/ui/SidebarBody.css");
const statusBarCss = read("./shell/statusBar/StatusBar.css");

/** boot.js が文字で読む 4 つのキー（宣言と同じ） */
const THEME = shellStorage.settings.theme.key;
const SIDEBAR = sidebarStorage.settings.open.key;
const WIDTH = sidebarStorage.settings.width.key;
const STATUS_BAR = shellStorage.settings.statusBarMode.key;

test("boot.js は宣言と同じキーを読む（テーマ・サイドバーの開閉と幅・ステータスバーの出し方）", () => {
  for (const key of [THEME, SIDEBAR, WIDTH, STATUS_BAR]) assert.ok(bootScript.includes(`localStorage.getItem("${key}")`), key);
});

interface Run {
  stored?: Record<string, string>;
  osDark?: boolean;
  hash?: string;
  broken?: boolean;
}

/** boot.js を偽の localStorage・matchMedia・document で動かし、<html> に付いた属性と変数を返す（グローバルは変えない） */
function runBoot({ stored = {}, osDark = false, hash = "", broken = false }: Run) {
  const attrs: Record<string, string> = {};
  const vars: Record<string, string> = {};
  const context = {
    localStorage: {
      getItem: (key: string) => {
        if (broken) throw new Error("読めない");
        return stored[key] ?? null;
      },
    },
    matchMedia: (query: string) => ({ matches: query === "(prefers-color-scheme: dark)" && osDark }),
    location: { hash },
    document: { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v), style: { setProperty: (k: string, v: string) => (vars[k] = v) } } },
  };
  vm.runInNewContext(bootScript, context);
  return { theme: attrs["data-theme"], shell: attrs["data-boot-shell"], width: vars["--boot-sidebar-w"], statusBar: attrs["data-boot-status-bar"] };
}

test("テーマ: light・dark・system（OS に合わせる）・未保存と知らない値はダーク（app/theme.ts と同じ）", () => {
  assert.equal(runBoot({ stored: { [THEME]: "light" } }).theme, "light");
  assert.equal(runBoot({ stored: { [THEME]: "dark" }, osDark: false }).theme, "dark");
  assert.equal(runBoot({ stored: { [THEME]: "system" }, osDark: true }).theme, "dark");
  assert.equal(runBoot({ stored: { [THEME]: "system" }, osDark: false }).theme, "light");
  assert.equal(runBoot({}).theme, "dark");
  assert.equal(runBoot({ stored: { [THEME]: "sepia" } }).theme, "dark");
});

test("骨組みの形: サイドバーを開いていれば sidebar、閉じていれば main、別ウィンドウは plain", () => {
  assert.equal(runBoot({}).shell, "sidebar");
  assert.equal(runBoot({ stored: { [SIDEBAR]: "1" } }).shell, "sidebar");
  assert.equal(runBoot({ stored: { [SIDEBAR]: "0" } }).shell, "main");
  assert.equal(runBoot({ hash: "#/popout/chat?id=3" }).shell, "plain");
  assert.equal(runBoot({ hash: "#/projects/1" }).shell, "sidebar");
});

test("サイドバーの幅: 未保存・壊れた値は 294、範囲の外は 200〜480 に丸める（useSidebar.ts と同じ）", () => {
  assert.equal(runBoot({}).width, "294px");
  assert.equal(runBoot({ stored: { [WIDTH]: "abc" } }).width, "294px");
  assert.equal(runBoot({ stored: { [WIDTH]: "320" } }).width, "320px");
  assert.equal(runBoot({ stored: { [WIDTH]: "120" } }).width, "200px");
  assert.equal(runBoot({ stored: { [WIDTH]: "900" } }).width, "480px");
  assert.equal(runBoot({ stored: { [WIDTH]: "300.6" } }).width, "301px");
});

test("localStorage が読めなくても投げない（既定の骨組みのまま）", () => {
  assert.deepEqual(runBoot({ broken: true }), { theme: undefined, shell: undefined, width: undefined, statusBar: undefined });
});

/** CSS の文字から、そのセレクタの塊の中の変数の値を読む */
function cssVar(css: string, selector: string, name: string): string | undefined {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) return undefined;
  const block = css.slice(start, css.indexOf("}", start));
  return block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]+)`))?.[1]?.toLowerCase();
}

test("骨組みの色は tokens.css の --bg・--bg-sunken・--border と同じ（ダーク・ライト）", () => {
  for (const selector of [":root", ':root[data-theme="light"]']) {
    assert.equal(cssVar(indexHtml, selector, "--boot-bg"), cssVar(tokensCss, selector, "--bg"), `${selector} --bg`);
    assert.equal(cssVar(indexHtml, selector, "--boot-sunken"), cssVar(tokensCss, selector, "--bg-sunken"), `${selector} --bg-sunken`);
    assert.equal(cssVar(indexHtml, selector, "--boot-line"), cssVar(tokensCss, selector, "--border"), `${selector} --border`);
  }
});

test("ウィンドウの地の色（THEME_BACKGROUNDS）は tokens.css の --bg と同じ", () => {
  assert.equal(THEME_BACKGROUNDS.dark, cssVar(tokensCss, ":root", "--bg"));
  assert.equal(THEME_BACKGROUNDS.light, cssVar(tokensCss, ':root[data-theme="light"]', "--bg"));
});

test("面の 4 段階と重ねの割合（THEME_SURFACES・THEME_FILLS）は tokens.css と同じ（ダーク・ライト）", () => {
  const blocks = { dark: ":root", light: ':root[data-theme="light"]' } as const;
  for (const theme of ["dark", "light"] as const) {
    const selector = blocks[theme];
    const surfaces = THEME_SURFACES[theme];
    for (const [key, name] of [["sunken", "--bg-sunken"], ["bg", "--bg"], ["elev", "--bg-elev"], ["strong", "--bg-strong"], ["text", "--text"]] as const) {
      assert.equal(surfaces[key], cssVar(tokensCss, selector, name), `${theme} ${name}`);
    }
    for (const level of ["subtle", "hover", "selected"] as const) {
      const block = tokensCss.slice(tokensCss.indexOf(`${selector} {`));
      const percent = block.match(new RegExp(`--fill-${level}-amount:\\s*([\\d.]+)%`))?.[1];
      assert.equal(Number(percent) / 100, THEME_FILLS[theme][level], `${theme} --fill-${level}`);
    }
  }
});

test("タイトルバー（信号機ボタンの行）は描かない: 本物の画面ではどの画面でもその場所は地と同じ色で、区切りの線もない", () => {
  // 地と少し違う色の面で描くと、React が描いた瞬間にタイトルバーの色だけが消えてちらつく
  assert.ok(!indexHtml.includes("boot-titlebar"));
  // 中身はサイドバーの欄とステータスバーだけ
  assert.ok(indexHtml.includes('<div id="root"><div class="boot-shell" aria-hidden="true"><div class="boot-sidebar"></div><div class="boot-status-bar"></div></div></div>'));
});

test("ステータスバーの出し方: show・hover・hide をそのまま、未保存と知らない値は show（statusBarMode.ts の既定と同じ）", () => {
  assert.equal(runBoot({}).statusBar, "show");
  assert.equal(runBoot({ stored: { [STATUS_BAR]: "hover" } }).statusBar, "hover");
  assert.equal(runBoot({ stored: { [STATUS_BAR]: "hide" } }).statusBar, "hide");
  assert.equal(runBoot({ stored: { [STATUS_BAR]: "big" } }).statusBar, "show");
});

test("骨組みの大きさは本物と同じ: ステータスバーは StatusBar.css の 24px で横幅いっぱい、その分サイドバーが短い。幅 720px 以下のサイドバーは Sidebar.css の上限 40dvh", () => {
  assert.match(statusBarCss, /\.status-bar \{[^}]*grid-column: 1 \/ -1;[^}]*height: 24px/);
  assert.match(indexHtml, /\.boot-status-bar \{[^}]*left: 0;[^}]*height: 24px/);
  assert.match(indexHtml, /\.boot-sidebar \{ height: calc\(100% - 24px - 45px\); \}/);
  const media = indexHtml.slice(indexHtml.indexOf("@media (max-width: 720px)"));
  assert.match(media, /\.boot-sidebar \{[^}]*height: 40dvh/);
  assert.match(sidebarCss, /\.sidebar \{[^}]*max-height: 40dvh/);
});

test("骨組みのサイドバーは本物と同じ囲い: 上 39px（44px の行より 5px 上）・左 6px・下 6px（--gutter）・角 8px（--radius）", () => {
  assert.match(indexHtml, /\.boot-sidebar \{[^}]*height: calc\(100% - 45px\);[^}]*margin: 39px 0 0 6px;[^}]*border-radius: 8px/);
  assert.match(sidebarCss, /\.sidebar-header \{[^}]*height: 44px/);
  assert.match(sidebarBodyCss, /\.sidebar-body \{[^}]*margin: -5px 0 var\(--gutter\) var\(--gutter\);[^}]*border-radius: var\(--radius\)/);
  assert.match(tokensCss, /--gutter: 6px;/);
  assert.match(tokensCss, /--radius: 8px;/);
});

test("骨組みの縦 1 列の境目は Sidebar.css と同じ 720px", () => {
  const width = (css: string) => css.match(/@media \(max-width: (\d+)px\)/)?.[1];
  assert.equal(width(indexHtml), "720");
  assert.equal(width(sidebarCss), "720");
});

test("boot.js は CSP の内側（meta の CSP のあと）で、入口のスクリプトより前に読む", () => {
  const csp = indexHtml.indexOf("Content-Security-Policy");
  const boot = indexHtml.indexOf('<script src="/boot.js"></script>');
  assert.ok(csp >= 0 && boot > csp && boot < indexHtml.indexOf('<script type="module"'));
});

test("CSP: <base> は自分の出どころだけ・フォームの送信先なし・埋め込みの object なし", () => {
  const csp = indexHtml.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1] ?? "";
  const directives = csp.split(";").map((d) => d.trim());
  // HTML の文書の iframe（srcdoc）は CSP を受け継ぐ。そこで入れる <base> はコアのファイルのルート（画面と同じ出どころ。projectAssetBase・noteAssetBase）なので 'self' で通る
  for (const d of ["base-uri 'self'", "form-action 'none'", "object-src 'none'"]) assert.ok(directives.includes(d), d);
});
