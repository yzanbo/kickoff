// コードの色付けの本体（Shiki）。色付けの Worker（lib/highlightWorker.ts）の中で動かす（画面のスレッドで文法の読み込み・正規表現での解析をしない）。
// DOM に触れない
import type { HighlighterCore, LanguageRegistration } from "shiki/core";
import type { AppliedTheme } from "@/foundation/ui/theme/appliedTheme";
import { findHeredocs } from "@/foundation/ui/code/heredoc";
import type { HighlightLanguage } from "./highlightLanguages";
import { isHighlightLanguage } from "./highlightLanguages";
import type { CodeToken } from "@/foundation/ui/lib/tokenCodec";
import { loadOnce } from "@/foundation/ui/lib/loadOnce";

type Loader = () => Promise<{ default: LanguageRegistration[] }>;

/** 言語の定義（使うときに読み込む） */
const LANGUAGES: Record<HighlightLanguage, Loader> = {
  typescript: () => import("shiki/langs/typescript.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  jsonc: () => import("shiki/langs/jsonc.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  scss: () => import("shiki/langs/scss.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  vue: () => import("shiki/langs/vue.mjs"),
  svelte: () => import("shiki/langs/svelte.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  xml: () => import("shiki/langs/xml.mjs"),
  shellscript: () => import("shiki/langs/shellscript.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  ruby: () => import("shiki/langs/ruby.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  java: () => import("shiki/langs/java.mjs"),
  kotlin: () => import("shiki/langs/kotlin.mjs"),
  swift: () => import("shiki/langs/swift.mjs"),
  c: () => import("shiki/langs/c.mjs"),
  cpp: () => import("shiki/langs/cpp.mjs"),
  php: () => import("shiki/langs/php.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  dockerfile: () => import("shiki/langs/dockerfile.mjs"),
  regexp: () => import("shiki/langs/regexp.mjs"),
  diff: () => import("shiki/langs/diff.mjs"),
  log: () => import("shiki/langs/log.mjs"),
};

// 色付けのライブラリは大きいので、使うときに初めて読み込む。配色は VS Code の Dark+ / Light+
const loadHighlighter = loadOnce(
  (): Promise<HighlighterCore> => Promise.all([
    import("shiki/core"),
    import("shiki/engine/javascript"),
    import("shiki/themes/dark-plus.mjs"),
    import("shiki/themes/light-plus.mjs"),
  ]).then(([{ createHighlighterCore }, { createJavaScriptRegexEngine }, dark, light]) =>
    // WASM を使わない正規表現のエンジン（扱えない書き方は飛ばす）
    createHighlighterCore({ themes: [dark.default, light.default], langs: [], engine: createJavaScriptRegexEngine({ forgiving: true }) }),
  ));

/** コードを行ごとの色付きの断片にする（色を付けない言語は null）。シェルの heredoc の本文は、言語が分かればその言語で色を付け直す */
export async function computeLines(code: string, lang: string, theme: AppliedTheme): Promise<CodeToken[][] | null> {
  if (!isHighlightLanguage(lang)) return null;
  const highlighter = await loadHighlighter();
  if (!highlighter.getLoadedLanguages().includes(lang)) await highlighter.loadLanguage((await LANGUAGES[lang]()).default);
  const { tokens } = highlighter.codeToTokens(code, { lang, theme: theme === "dark" ? "dark-plus" : "light-plus" });
  // 字形のない断片（0・未設定の -1）は fontStyle を持たせない（詰めて戻したときと同じ形にする）
  const lines = tokens.map((line) => line.map(({ content, color, fontStyle }): CodeToken => (fontStyle && fontStyle > 0 ? { content, color, fontStyle } : { content, color })));
  return lang === "shellscript" ? recolorHeredocs(code, lines, theme) : lines;
}

/**
 * シェルの heredoc の本文（python3 - <<'EOF' … EOF など）は、シェルの文法では文字列の色 1 色になるので、
 * 言語の分かるものは、その言語で色を付け直す（どの言語かは lib/heredoc.ts）
 */
async function recolorHeredocs(code: string, lines: CodeToken[][], theme: AppliedTheme): Promise<CodeToken[][]> {
  const source = code.split("\n");
  for (const { start, end, lang } of findHeredocs(source)) {
    if (!lang || end === start) continue;
    const body = await computeLines(source.slice(start, end).join("\n"), lang, theme);
    // 行の数が合うときだけ入れ替える（ほかの本文の行の番号がずれないように）
    if (body?.length === end - start) lines.splice(start, end - start, ...body);
  }
  return lines;
}
