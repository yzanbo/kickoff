// AI に見せないノートの守り（純粋な関数に近い。リンクを解くためにファイルの有無だけを見る）:
// AI に見せないノートは「AI と関わらない場所」なので、読む・書く・動かす・消す（kickoff-trash も）を、権限モードに関係なく断る。
// ファイルのツール（Read・Write・Edit・NotebookEdit）はパスが中なら、探すツール（Grep・Glob）は探す場所が中か上のフォルダなら断る
// （上のフォルダから探すと、名前と中身が結果に出るため）。Bash はコマンドの語・リダイレクトの先・書いたパスが中を指せば断る
// （~・$HOME・相対パス（cd の後も）・..・リンク・引用符・glob・{a,b} を解いて比べる）。上のフォルダを再帰で読むコマンド（grep -r ~ など）は、
// 砂場の読みを止める設定（bashSandbox.ts の deniedReadDirs）に任せる。うっかりを防ぐもので、名前を変数で組み立てる・スクリプトのファイルに書くなど、
// わざと避ける書き方までは見抜けない
import path from "node:path";
import { commandWords, scanCommands, type Word } from "@/foundation/core/shell/shellWords";
import { expandHome, isInside, realPathLoose } from "@/foundation/core/system/paths";
import type { DenyVerdict, GuardCall, GuardRule } from "@/features/guard/core/rules";
import { normalizeCommand } from "@/features/guard/core/guard/selfProtection";
import { claudeToolOf } from "@shared/ai/claudeTools";

/** 断るときに AI に返す文（場所は書かない。断りの文で場所を伝えないため。ただし砂場を入れた Claude は、Claude Code が伝える砂場の設定で場所を知る） */
const DENIED = "そこは利用者の「AI に見せないノート」の場所なので、AI からは読めません（書く・動かす・消すこともできません）。AI に見せたいノートがあれば、利用者にふつうのノートへ動かしてもらってください";
const DENIED_SEARCH = "探す場所の中に利用者の「AI に見せないノート」があるので、そこからは探せません（結果に名前と中身が出るため）。もっと狭いフォルダを指定して探してください";

/** glob の印（シェルと Glob のツールで同じ） */
const GLOB_CHARS = /[*?[]/;
/** {a,b} を開く数の上限（大きな組み合わせで重くならないように） */
const MAX_EXPANSIONS = 64;

/** AI に読ませない場所（字面と、リンクを解いた実体の絶対パス） */
interface HiddenRoots {
  dirs: string[];
}

/** パスとその実体 */
const variants = (p: string) => [...new Set([path.resolve(p), realPathLoose(p)])];

/** 中（そのもの・中のファイル）か */
const isHidden = (roots: HiddenRoots, p: string) => variants(p).some((t) => roots.dirs.some((dir) => isInside(dir, t)));
/** 上のフォルダ（そのもの・祖先）か */
const isAbove = (roots: HiddenRoots, p: string) => variants(p).some((t) => roots.dirs.some((dir) => isInside(t, dir)));

/** {a,b} を開く（入れ子は外から 1 つずつ。上限を超えたらそこまで） */
export function expandBraces(word: string): string[] {
  const out: string[] = [];
  const queue = [word];
  while (queue.length > 0 && out.length + queue.length <= MAX_EXPANSIONS) {
    const current = queue.shift()!;
    const open = current.indexOf("{");
    const close = open < 0 ? -1 : current.indexOf("}", open);
    const inner = close < 0 ? "" : current.slice(open + 1, close);
    if (close < 0 || !inner.includes(",")) {
      out.push(current);
      continue;
    }
    for (const alt of inner.split(",")) queue.push(current.slice(0, open) + alt + current.slice(close + 1));
  }
  return [...out, ...queue];
}

/** glob の 1 段を正規表現にする（* と ? は区切りをまたがない。[!…] は [^…]） */
function segmentRegex(segment: string): RegExp {
  let re = "";
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (ch === "*") re += "[^/]*";
    else if (ch === "?") re += "[^/]";
    else if (ch === "[") {
      const end = segment.indexOf("]", i + 1);
      if (end < 0) re += "\\[";
      else {
        const body = segment.slice(i + 1, end).replace(/^!/, "^").replace(/\\/g, "\\\\");
        re += `[${body}]`;
        i = end;
      }
    } else re += ch.replace(/[.+^${}()|\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** glob（絶対パス）が中を指しうるか（AI に読ませない場所の段まで全部が合う・途中に ** がある）。短くて上の一覧だけのものは通す */
function globReaches(roots: HiddenRoots, pattern: string): boolean {
  const parts = pattern.split("/").filter(Boolean);
  // 決まった頭（glob の印より前の段）はリンクを解いて比べる
  const fixed = parts.findIndex((p) => GLOB_CHARS.test(p));
  const head = fixed < 0 ? parts : parts.slice(0, fixed);
  const heads = variants(`/${head.join("/")}`).map((h) => h.split("/").filter(Boolean));
  return heads.some((h) => {
    const segments = [...h, ...(fixed < 0 ? [] : parts.slice(fixed))];
    return roots.dirs.some((dir) => {
      const target = dir.split("/").filter(Boolean);
      for (let i = 0; i < target.length; i++) {
        const segment = segments[i];
        if (segment === undefined) return false;
        if (segment === "**") return true;
        if (!segmentRegex(segment).test(target[i])) return false;
      }
      return true;
    });
  });
}

/** 語 1 つ（パスかもしれないもの）が中を指すか。cwd で解き、glob ならその形で比べる */
function wordReaches(roots: HiddenRoots, cwd: string, word: string): boolean {
  return expandBraces(word).some((text) => {
    if (!text) return false;
    const abs = path.resolve(cwd, expandHome(text));
    return GLOB_CHARS.test(text) ? globReaches(roots, abs) : isHidden(roots, abs);
  });
}

/** 語から、パスとして見る文字列（そのもの・「=」の後ろ。--file=… や VAR=… の値） */
const candidatesOf = (text: string) => (text.includes("=") ? [text, text.slice(text.indexOf("=") + 1)] : [text]);

/** リダイレクトの先（shellWords は語に入れないので、文から拾う。引用符で囲んだ先は空白を含めて 1 つ。データのフォルダは Application Support の下にあるため） */
const redirectTargets = (command: string) =>
  [...command.matchAll(/[<>]+&?\s*(?:"([^"]*)"|'([^']*)'|([^\s;&|()"']+))/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? "").filter((t) => t !== "" && !/^\d+$/.test(t));

/** Bash のコマンドが中を指すか（作業フォルダは cd・pushd で動いたものも追う） */
function commandReaches(roots: HiddenRoots, cwd: string, command: string): boolean {
  const normalized = normalizeCommand(command);
  // 字面のまま書いたパス（$(…)・引用符の中も）
  if (roots.dirs.some((dir) => new RegExp(`${dir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[/"'\\s;)|&])`).test(normalized))) return true;
  let here = cwd;
  const found = scanCommands(normalized, (segment: Word[]) => {
    const { words } = commandWords(segment);
    const head = words[0] ? path.basename(words[0].text) : "";
    for (const w of segment) {
      if (!w.dynamic && candidatesOf(w.text).some((c) => wordReaches(roots, here, c))) return true;
    }
    // cd・pushd の後の相対パスは、動いた先で解く
    const target = words[1];
    if ((head === "cd" || head === "pushd") && target && !target.dynamic) here = path.resolve(here, expandHome(target.text));
    return null;
  });
  return found === true || redirectTargets(normalized).some((t) => wordReaches(roots, here, t) || wordReaches(roots, cwd, t));
}

/** Glob の pattern（絶対パス・~ なら探す場所に足す） */
function searchBases(call: GuardCall): string[] {
  const base = typeof call.input.path === "string" && call.input.path !== "" ? call.input.path : call.cwd;
  const pattern = call.name === "Glob" && typeof call.input.pattern === "string" ? expandHome(call.input.pattern) : null;
  if (!pattern) return [base];
  const parts = path.resolve(base, pattern).split("/");
  const fixed = parts.findIndex((p) => GLOB_CHARS.test(p));
  return [base, fixed < 0 ? parts.join("/") : parts.slice(0, fixed).join("/") || "/"];
}

/**
 * ツールの呼び出しが AI に見せないノートの場所を指していれば断る。パスの欄は作業フォルダで解いたもの（scope.ts の resolveCallPaths）。
 * hiddenDirs は AI に読ませない場所（notes の turnParts.ts が出す）
 */
export function evaluateAiHiddenAccess(hiddenDirs: readonly string[], call: GuardCall): DenyVerdict {
  const roots: HiddenRoots = { dirs: [...new Set(hiddenDirs.flatMap(variants))] };
  if (roots.dirs.length === 0) return { kind: "pass" };
  const spec = claudeToolOf(call.name);
  if (spec?.searches) {
    const bases = searchBases(call);
    return bases.some((b) => isHidden(roots, b) || isAbove(roots, b)) ? { kind: "deny", reason: DENIED_SEARCH } : { kind: "pass" };
  }
  const file = spec?.pathKey ? call.input[spec.pathKey] : undefined;
  if (typeof file === "string" && file !== "") return isHidden(roots, file) ? { kind: "deny", reason: DENIED } : { kind: "pass" };
  if (call.name === "Bash" && typeof call.input.command === "string" && commandReaches(roots, call.cwd, call.input.command)) return { kind: "deny", reason: DENIED };
  return { kind: "pass" };
}

/** AI に見せないノートの守り（Bash とパスを取るファイル・探すツール） */
export function aiHiddenRule(hiddenDirs: readonly string[]): GuardRule {
  return {
    name: "aiHidden",
    kind: "deny",
    sees: (call) => call.name === "Bash" || Boolean(claudeToolOf(call.name)?.pathKey),
    check: (call) => evaluateAiHiddenAccess(hiddenDirs, call),
  };
}
