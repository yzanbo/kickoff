// draw.io の編集画面（npm にないもの）を、決めた版の jgraph/drawio から取ってきて、要るファイルだけを src/foundation/ui/kit/drawio/vendor/ に置く。
//   node scripts/vendor-drawio.mjs           取ってきて、指紋が決めた値と同じときだけ置く
//   node scripts/vendor-drawio.mjs --check   置いてあるファイルの指紋が決めた値と同じかを確かめる（取りにいかない）
//   node scripts/vendor-drawio.mjs --update  版を上げる・置くファイルを変えるとき: 取ってきて置き、新しい指紋を表示する（PINNED を書き換えてからコミットする）
// 置くもの: webapp/ に draw.io の src/main/webapp のうち、編集画面を通信なしで動かすのに要るものだけ（INCLUDE。雛形 templates・数式 math4・
// オンライン版のつなぎ integrate.min.js・クラウドの保存先の部品・英語以外の言葉は入れない）と、許諾の文 LICENSE。
// 取るのはタグのアーカイブ（git がなくても取れ、部分の写しより手順が少ない）。置いた中身は webapp/ 全体の指紋 1 つで確かめる。
// リポジトリに置く（ビルドのときに取らない）のは、ビルド・開発版の起動をネットにつながずにでき、同じコミットからいつも同じアプリを作るため
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";

/** 版と、置く webapp/ の指紋（ファイルの数と、「相対パス<TAB>SHA-256」の行を並べた文字の SHA-256）。--update が表示する値に書き換える */
const PINNED = {
  tag: "v32.8.0",
  webapp: { files: 2245, sha256: "2b545eb0b324639de13b76572678307cf2fbc8bcef6c377b28d2dbb95b8d240d" },
};

const ARCHIVE = `https://codeload.github.com/jgraph/drawio/tar.gz/refs/tags/${PINNED.tag}`;
const OUT = "src/foundation/ui/kit/drawio/vendor";
const WEBAPP = "src/main/webapp";

/**
 * webapp の中の置くもの（「/」で終わるものはフォルダごと、* はファイル名の中だけ）。実際に編集画面を開き、図形の欄・その他の図形・メニュー・
 * 書式の欄・暗い見た目を使って、読み込んだファイルを数えて決めた。本体は起動の途中で shapes・stencils・extensions を読み、
 * 組織図の配置は orgchart、PlantUML の取り込みは plantuml を使うときに読む。言葉は日本語だけ（Kickoff は lang=ja で開く）。
 * 画像の多くは本体に data: で入っていて、ファイルで読むのは図形の画像（img/。図にも使われる）・その他の図形の見本（images/sidebar-*）・いくつかの印だけ
 */
const INCLUDE = [
  "js/app.min.js",
  "js/extensions.min.js",
  "js/stencils.min.js",
  "js/shapes-14-6-5.min.js",
  "js/orgchart.min.js",
  "js/plantuml/drawio-plantuml.min.js",
  "resources/dia_ja.txt",
  "styles/grapheditor.css",
  "styles/high-contrast.css",
  "styles/default.xml",
  "styles/dark-default.xml",
  "styles/fonts/",
  "mxgraph/css/common.css",
  "mxgraph/images/",
  "img/",
  "stencils/",
  "images/sidebar-*.png",
  "images/text-examples/",
  "images/spin.gif",
  "images/droptarget.png",
  "images/transparent.gif",
  "images/collapsed.gif",
  "images/expanded.gif",
  "images/1x1.png",
  "images/list.svg",
  "images/save.png",
  "images/logo.png",
  "images/logo-flat-small.png",
  "images/drawlogo48.png",
  "images/drawlogo128.png",
  "images/github-logo.svg",
  "images/github-logo-white.svg",
];

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/** フォルダの下のファイル（相対パス・区切りは /・並びは決まった順） */
function walk(dir) {
  const out = [];
  const visit = (at) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name);
      if (statSync(path).isDirectory()) visit(path);
      else out.push(relative(dir, path).split(sep).join("/"));
    }
  };
  visit(dir);
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** ファイルが INCLUDE の決まり 1 つに合うか */
function matchesRule(rel, rule) {
  if (rule.endsWith("/")) return rel.startsWith(rule);
  if (!rule.includes("*")) return rel === rule;
  const [head, tail] = rule.split("*");
  return rel.startsWith(head) && rel.endsWith(tail) && !rel.slice(head.length, rel.length - tail.length).includes("/");
}

/** 置くファイルか（INCLUDE のどれかに合うか） */
const included = (rel) => INCLUDE.some((rule) => matchesRule(rel, rule));

/** フォルダの指紋（ファイルの数と、相対パスと中身の SHA-256 の行を並べた文字の SHA-256） */
function fingerprint(dir) {
  const files = walk(dir);
  return { files: files.length, sha256: sha256(files.map((rel) => `${rel}\t${sha256(readFileSync(join(dir, rel)))}\n`).join("")) };
}

/** 置いてある webapp/ の指紋が決めた値と同じか */
function matches() {
  try {
    const now = fingerprint(join(OUT, "webapp"));
    return now.files === PINNED.webapp.files && now.sha256 === PINNED.webapp.sha256;
  } catch {
    return false;
  }
}

function fetchAndWrite(update) {
  const work = mkdtempSync(join(tmpdir(), "kickoff-drawio-"));
  try {
    fetchInto(work, update);
  } finally {
    // 取ってきたアーカイブと展開したものは一時フォルダごと捨てる（置くのは OUT の写しだけ）
    rmSync(work, { recursive: true, force: true });
  }
}

function fetchInto(work, update) {
  const archive = join(work, "drawio.tar.gz");
  // curl で取る（macOS に入っていて、HTTPS_PROXY などの通り道の設定にも従うため）
  execFileSync("curl", ["-fsSL", "--retry", "2", "-o", archive, ARCHIVE], { stdio: ["ignore", "ignore", "inherit"] });
  // アーカイブの頭のフォルダは drawio-<版の数字>（タグの v を外したもの）
  const root = `drawio-${PINNED.tag.replace(/^v/, "")}`;
  execFileSync("tar", ["-xzf", archive, "-C", work, `${root}/LICENSE`, `${root}/${WEBAPP}`], { stdio: ["ignore", "ignore", "inherit"] });
  const source = join(work, root, WEBAPP);
  const staged = join(work, "out");
  const picked = walk(source).filter(included);
  for (const rel of picked) {
    mkdirSync(dirname(join(staged, "webapp", rel)), { recursive: true });
    cpSync(join(source, rel), join(staged, "webapp", rel));
  }
  // 版を上げてファイルの名前が変わったときに気づけるよう、何にも合わなかった決まりを知らせる
  for (const rule of INCLUDE) if (!picked.some((rel) => matchesRule(rel, rule))) console.warn(`合うファイルがありません: ${rule}`);
  const got = fingerprint(join(staged, "webapp"));
  if ((got.files !== PINNED.webapp.files || got.sha256 !== PINNED.webapp.sha256) && !update) {
    console.error("取ってきたファイルの指紋が決めた値と違うので、置きませんでした。版を上げる・置くファイルを変えるときは --update。");
    process.exitCode = 1;
    return;
  }
  rmSync(join(OUT, "webapp"), { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  cpSync(join(staged, "webapp"), join(OUT, "webapp"), { recursive: true });
  cpSync(join(work, root, "LICENSE"), join(OUT, "LICENSE"));
  console.log(`${PINNED.tag} の編集画面（${got.files} ファイル）を ${OUT}/webapp に置きました。`);
  if (update) console.log(JSON.stringify({ webapp: got }, null, 2));
}

const args = new Set(process.argv.slice(2));
if (args.has("--check")) {
  if (!matches()) {
    console.error(`draw.io の部品の指紋が決めた値と違います（node scripts/vendor-drawio.mjs で取り直す）`);
    process.exit(1);
  }
  console.log(`draw.io の部品は ${PINNED.tag} のままです。`);
} else {
  fetchAndWrite(args.has("--update"));
}
