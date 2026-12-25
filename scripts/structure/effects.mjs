// 構造の検査の effect: useEffect・useLayoutEffect・useInsertionEffect を、理由つきの一覧にあるファイルだけで使い、React の外の物に触っているか
import { Visitor } from "oxc-parser";
import { isCodeFile, matchesAny, parseCode } from "./parse.mjs";
import { collectNames, inspect, nameOf } from "./effectTouch.mjs";

export const EFFECTS = new Set(["useEffect", "useLayoutEffect", "useInsertionEffect"]);
// 構文木にするファイル（effect の名前が出るか、React の全部を渡すか。ほかは読まずに飛ばす）
const MAY_USE = new RegExp(`\\b(?:${[...EFFECTS].join("|")})\\b|export\\s*\\*[^;\\n]*["']react["']`);
// effect のすぐ上に書く、残す理由のコメント
const KEEP = /^\s*\/\/\s*残す[:：]\s*\S/;

// 名前としてだけ出る所（オブジェクトのキー・a.useEffect・型）を除いて、呼ばずに使っている effect の名前を集める
function passedAround(program) {
  const out = new Set();
  const visit = (node, parent, slot) => {
    if (Array.isArray(node)) return node.forEach((x) => visit(x, parent, slot));
    if (!node || typeof node !== "object" || typeof node.type !== "string") return;
    if (node.type === "ImportDeclaration" || node.type === "ExportAllDeclaration" || node.type.startsWith("TSType") || node.type.startsWith("TSInterface") || node.type === "TSPropertySignature") return;
    if (node.type === "Identifier" && EFFECTS.has(node.name)) {
      const asName = !parent.computed && ((slot === "key" && !parent.shorthand) || (slot === "property" && parent.type === "MemberExpression") || slot === "exported");
      const called = parent.type === "CallExpression" && slot === "callee";
      if (!asName && !called) out.add(node.name);
    }
    for (const key of Object.keys(node)) if (node[key] && typeof node[key] === "object") visit(node[key], node, key);
  };
  visit(program, {}, "");
  return out;
}

// React の effect の取り込み方。uses: 名前のまま取り込んだか / hidden: 検査が追えない取り込み方
export function effectImports(program) {
  const found = { uses: false, hidden: [] };
  const isReact = (n) => n?.type === "Literal" && n.value === "react";
  new Visitor({
    ImportDeclaration(n) {
      if (!isReact(n.source) || n.importKind === "type") return;
      for (const s of n.specifiers) {
        if (s.type !== "ImportSpecifier" || s.imported.name === "default") found.hidden.push("React を丸ごと取り込む");
        else if (s.importKind !== "type" && EFFECTS.has(s.imported.name)) {
          if (s.local.name === s.imported.name) found.uses = true;
          else found.hidden.push(`${s.imported.name} を別の名前（${s.local.name}）で取り込む`);
        }
      }
    },
    ExportNamedDeclaration(n) {
      if (isReact(n.source)) for (const s of n.specifiers) if (EFFECTS.has(s.local.name)) found.hidden.push(`${s.local.name} をほかのファイルへ渡す`);
    },
    ExportAllDeclaration(n) {
      if (isReact(n.source)) found.hidden.push("React の全部をほかのファイルへ渡す");
    },
    ImportExpression(n) {
      if (isReact(n.source)) found.hidden.push('import("react")');
    },
    CallExpression(n) {
      if (n.callee.type === "Identifier" && n.callee.name === "require" && isReact(n.arguments[0])) found.hidden.push('require("react")');
    },
  }).visit(program);
  if (found.uses) for (const name of passedAround(program)) found.hidden.push(`${name} を呼ばずに渡す・別の名前に入れる`);
  return found;
}

// 行 line のすぐ上に続くコメントの行に「残す: 理由」があるか
function isKept(lines, line) {
  for (let i = line - 2; i >= 0 && lines[i].trim().startsWith("//"); i--) if (KEEP.test(lines[i])) return true;
  return false;
}

// 外の物に触っていない effect（行と、代わりにしていること）と、要らなくなった「残す」
export function insideEffects(program, source) {
  const names = collectNames(program, source);
  const lines = source.split("\n");
  const out = [];
  new Visitor({
    CallExpression(n) {
      if (!EFFECTS.has(nameOf(n.callee)) || !n.arguments[0]) return;
      const found = inspect(n.arguments[0], names);
      const what = [...found.state, ...found.parent, ...found.ref];
      const line = source.slice(0, n.start).split("\n").length;
      const kept = isKept(lines, line);
      const inside = found.outside.size === 0 && what.length > 0;
      if (inside !== kept) out.push({ line, what, kept });
    },
  }).visit(program);
  return out;
}

const ASK = "effect は React の外の物（画面の要素・通信・タイマー・保存など）に合わせるときだけ使う。React の中で済むなら、描くときの計算・操作の関数・key で書く（docs/work-rules.md の「effect」）";

// sources: ファイル → 中身。config.effects: { files, notTests（補助の testing は見る）, allowFile（{ ファイル: 何と合わせるか } の JSON） }
export function checkEffects(sources, config) {
  const rule = config.effects;
  if (!rule) return [];
  const out = [];
  const add = (key, message) => out.push({ kind: "effect", key: `effect:${key}`, message });
  const text = sources.get(rule.allowFile) ?? "{}";
  let allow;
  try {
    allow = JSON.parse(text);
  } catch (e) {
    add("json", `${rule.allowFile}: JSON として読めない（${e instanceof Error ? e.message : String(e)}）。ほかのブランチを取り込んだときの、ぶつかりの印や「,」の抜けを直す`);
    return out;
  }
  // 同じファイルの行が 2 つあると、JSON の読み方では後ろだけが残るので、文字で数える
  const keys = [...text.matchAll(/^\s*"([^"]+)"\s*:/gm)].map((m) => m[1]);
  const listed = Object.keys(allow);
  const using = new Set();
  for (const [file, source] of sources) {
    if (!isCodeFile(file) || !matchesAny(file, rule.files) || matchesAny(file, rule.notTests ?? []) || !MAY_USE.test(source)) continue;
    const { program } = parseCode(file, source);
    const { uses, hidden } = effectImports(program);
    for (const how of hidden) add(`${file}:hidden:${how}`, `${file}: ${how}書き方はしない（effect を使うファイルを数えられない。使う名前だけを import { … } from "react" で取り込む）`);
    if (!uses) continue;
    using.add(file);
    if (!(file in allow)) add(`${file}:new`, `${file}: ${ASK}。使ってよいなら ${rule.allowFile} の順の所に足す: ${JSON.stringify(file)}: "何と合わせるか"`);
    for (const { line, what, kept } of insideEffects(program, source))
      if (kept) add(`${file}:${line}:keep`, `${file}:${line}: 「残す: 理由」は要らない（外の物に触っているので、書かなくても通る）`);
      else add(`${file}:${line}:inside`, `${file}:${line}: 外の物に触らず ${what.join("・")} だけをしている。${ASK}。渡された関数の先で外の物を動かすなら、すぐ上に「残す: 理由」のコメント`);
  }
  const twice = keys.find((file, i) => keys.indexOf(file) !== i);
  if (twice) add(`${twice}:twice`, `${rule.allowFile}: ${twice} が 2 行ある（1 行にまとめる）`);
  for (const file of listed) {
    if (!using.has(file)) add(`${file}:stale`, `${rule.allowFile}: ${file} はもう effect を使っていない（行を消す。名前を変えたなら新しい名前に直す）`);
    if (!String(allow[file]).trim()) add(`${file}:reason`, `${rule.allowFile}: ${file} の理由が空（何と合わせるかを書く）`);
  }
  const unsorted = listed.find((file, i) => i > 0 && listed[i - 1] > file);
  if (unsorted) add(`${unsorted}:order`, `${rule.allowFile}: ${unsorted} の順が違う（ファイルの名前の順に並べる。ほかのブランチと同じ所に足してぶつかるのを減らすため）`);
  return out;
}
