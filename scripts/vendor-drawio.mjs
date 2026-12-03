// draw.io の図を描く部品（npm にないもの）を、決めた版の jgraph/drawio から取ってきて src/foundation/ui/kit/drawio/vendor/ に置く。
//   node scripts/vendor-drawio.mjs           取ってきて、指紋が決めた値と同じときだけ置く
//   node scripts/vendor-drawio.mjs --check   置いてあるファイルの指紋が決めた値と同じかを確かめる（取りにいかない）
//   node scripts/vendor-drawio.mjs --update  版を上げるとき: 取ってきて置き、新しい指紋を表示する（PINNED を書き換えてからコミットする）
// 置くもの: 表示の部品 viewer-static.min.js・全図形の束 stencils.min.js（XML の図形。部品の読み込みの関数を差し替え、通信せずに出す）・
// 画像の図形の束 images.json（img/lib の下のパス → SVG は文字・PNG は base64。図が使う分だけ画面が data: にして枠へ渡す）・許諾の文 2 つ。
// 取るのは git の部分の写し（https。ファイルを 1 つずつ落とすより速い）
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";

/** 版と、置くファイルの SHA-256（16 進）。版を上げたら --update が表示する値に書き換える */
const PINNED = {
  tag: "v32.8.0",
  files: {
    "viewer-static.min.js": "69eb8dcfaea88413cf083d1beafb3521d2cc766a45930622632a20ff96ceec73",
    "stencils.min.js": "c9beaba2221993dcb398802078b7d44222edaa2cfa09b9b1541aa2c846ee948c",
    "images.json": "1a4e5c69b610876146a00e83191cfe952f92498c30709dc17891a92a71e7e447",
  },
};

const REPO = "https://github.com/jgraph/drawio.git";
const OUT = "src/foundation/ui/kit/drawio/vendor";
/** リポジトリの中の場所 → 置く名前（許諾の文。部品と同じ版のもの） */
const COPIES = {
  "src/main/webapp/js/viewer-static.min.js": "viewer-static.min.js",
  "src/main/webapp/js/stencils.min.js": "stencils.min.js",
  LICENSE: "LICENSE",
  "src/main/webapp/stencils/LICENSE": "STENCILS-LICENSE",
};
const IMAGE_DIR = "src/main/webapp/img/lib";

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/** フォルダの下のファイル（相対パス・区切りは /・並びは決まった順） */
function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

/** img/lib の下の画像を 1 つの JSON にする（キーの並びを決めて、同じ版からはいつも同じ中身にする） */
function imageBundle(dir) {
  const entries = walk(dir)
    .map((path) => [relative(dir, path).split(sep).join("/"), path])
    .filter(([key]) => /\.(svg|png)$/i.test(key))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const bundle = {};
  for (const [key, path] of entries) {
    const data = readFileSync(path);
    bundle[key] = key.toLowerCase().endsWith(".svg") ? data.toString("utf8") : data.toString("base64");
  }
  return `${JSON.stringify(bundle)}\n`;
}

/** 置いてあるファイルの指紋を決めた値と比べ、違うものの名前を返す */
function mismatches() {
  return Object.entries(PINNED.files).filter(([name, hash]) => {
    try {
      return sha256(readFileSync(join(OUT, name))) !== hash;
    } catch {
      return true;
    }
  });
}

function fetchAndWrite(update) {
  const work = mkdtempSync(join(tmpdir(), "kickoff-drawio-"));
  try {
    fetchInto(work, update);
  } finally {
    // 取ってきた写しは一時フォルダごと捨てる（置くのは OUT の写しだけ）
    rmSync(work, { recursive: true, force: true });
  }
}

function fetchInto(work, update) {
  const repo = join(work, "drawio");
  const run = (args) => execFileSync("git", args, { stdio: ["ignore", "ignore", "inherit"] });
  run(["-c", "advice.detachedHead=false", "clone", "--depth", "1", "--filter=blob:none", "--sparse", "--branch", PINNED.tag, REPO, repo]);
  run(["-C", repo, "sparse-checkout", "set", "--no-cone", ...Object.keys(COPIES).map((p) => `/${p}`), `/${IMAGE_DIR}/`]);
  const staged = join(work, "out");
  mkdirSync(staged);
  for (const [from, to] of Object.entries(COPIES)) copyFileSync(join(repo, from), join(staged, to));
  writeFileSync(join(staged, "images.json"), imageBundle(join(repo, IMAGE_DIR)));
  const hashes = Object.fromEntries(Object.keys(PINNED.files).map((name) => [name, sha256(readFileSync(join(staged, name)))]));
  const differ = Object.entries(hashes).filter(([name, hash]) => PINNED.files[name] !== hash);
  if (differ.length > 0 && !update) {
    console.error(`取ってきたファイルの指紋が決めた値と違うので、置きませんでした（${differ.map(([n]) => n).join(", ")}）。版を上げるときは --update。`);
    process.exitCode = 1;
    return;
  }
  mkdirSync(OUT, { recursive: true });
  for (const name of Object.values(COPIES).concat("images.json")) copyFileSync(join(staged, name), join(OUT, name));
  console.log(`${PINNED.tag} の部品を ${OUT} に置きました。`);
  if (update) console.log(JSON.stringify(hashes, null, 2));
}

const args = new Set(process.argv.slice(2));
if (args.has("--check")) {
  const bad = mismatches();
  if (bad.length > 0) {
    console.error(`draw.io の部品の指紋が決めた値と違います: ${bad.map(([n]) => n).join(", ")}（node scripts/vendor-drawio.mjs で取り直す）`);
    process.exit(1);
  }
  console.log(`draw.io の部品は ${PINNED.tag} のままです。`);
} else {
  fetchAndWrite(args.has("--update"));
}
