// 書き方の誤りで描けなかった flowchart の文を、文字を引用符で囲んで描ける形に直す（描けなかったときだけ使う。パソコンとスマホで同じ決まり）。
// AI はかっこ・記号の入った subgraph の題名・箱・線の文字を引用符なしで書きがちで、Mermaid は 1 か所の誤りで図全体を描かない
// （subgraph の題名の「（」は Lexical error、箱の [配列 [0]]・(人)・線の |a (b)| は Parse error）。
// 引用符で囲んでも見た目は変わらないので、描けた図には使わず、描けなかった図の 2 回目にだけ使う（直せないものはそのまま返す）

/** flowchart（graph）の頭の行 */
const FLOWCHART_HEAD = /^\s*(?:flowchart|graph)\b/;

/** 文字を直さない行（設定・配色・クリック・向き・閉じ・コメント・形のデータ） */
const SKIP_LINE = /^\s*(?:%%|classDef\b|class\b|style\b|linkStyle\b|click\b|direction\b|end\s*;?\s*$|accTitle\b|accDescr\b)|@\{/;

/** subgraph の行（題名の部分を取る） */
const SUBGRAPH_LINE = /^(\s*subgraph\s+)(.+?)(\s*;?\s*)$/;

/** そのまま ID として読める題名（引用符で囲まなくても描ける・ほかの行から ID で指されているかもしれないので変えない） */
const PLAIN_ID = /^[\p{L}\p{N}_]+$/u;

/** subgraph の「ID[題名]」「ID["題名"]」の形 */
const ID_WITH_TITLE = /^[\p{L}\p{N}_-]+\s*\[/u;

/** 箱の形の開きと閉じ（長いものから順に試す） */
const SHAPES: readonly (readonly [string, string])[] = [
  ["[[", "]]"],
  ["[(", ")]"],
  ["((", "))"],
  ["([", "])"],
  ["{{", "}}"],
  ["[", "]"],
  ["(", ")"],
  ["{", "}"],
];

/** 箱の閉じのあとに来てよいもの（行の終わり・; ・& ・::: ・線） */
const AFTER_CLOSE = /^\s*(?:$|;|&|:::|[-=.~<ox]*[-=.~]{2})/;

/** 線の終わりの文字（この直後の | … | は線の文字） */
const EDGE_END = /[-=.>ox]$/;

const ID_CHAR = /[\p{L}\p{N}_]/u;

/** 文字を挟む線の始まり（-- ・== ・-. のあとに空白）と終わり（-->・---・==>・===・.->・.-） */
const TEXT_EDGE_OPEN = /^(?:--|==|-\.)\s/;
const TEXT_EDGE_CLOSE = /-{2,}>|-{3,}|={2,}>|={3,}|\.-+>|\.-+/;

/** 引用符で囲んだ文字（中の " は Mermaid の文字の参照にする） */
const quote = (text: string) => `"${text.replace(/"/g, "#quot;")}"`;

/** 箱の中身を引用符で囲む（[/ … /]・[\ … \] の形は、斜めの印を残して中だけを囲む） */
function quoteLabel(open: string, content: string): string {
  const trimmed = content.trim();
  if (trimmed.startsWith('"') || trimmed === "") return content;
  if (open === "[" && /^[/\\].*[/\\]$/s.test(trimmed) && trimmed.length >= 2) {
    return `${trimmed[0]}${quote(trimmed.slice(1, -1))}${trimmed.at(-1)}`;
  }
  return quote(trimmed);
}

/** 箱の中身の閉じの位置（閉じのあとに線・行の終わりが来る最初のもの。見つからなければ -1） */
function findClose(line: string, from: number, close: string): number {
  for (let i = line.indexOf(close, from); i >= 0; i = line.indexOf(close, i + 1)) {
    if (AFTER_CLOSE.test(line.slice(i + close.length))) return i;
  }
  return -1;
}

/** 1 行の箱の中身と線の文字を引用符で囲む（引用符の中は飛ばす） */
function repairLine(line: string): string {
  let out = "";
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    // 引用符の中はそのまま
    if (ch === '"') {
      const end = line.indexOf('"', i + 1);
      if (end < 0) return line;
      out += line.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    // 線の中の文字 A -- 文字 --> B（引用符なしでもかっこが描けるので、線の終わりまでそのまま。中のかっこを箱と読まないように）
    const textEdge = TEXT_EDGE_OPEN.exec(line.slice(i));
    if (textEdge && !/[-=.]$/.test(out)) {
      const rest = line.slice(i + textEdge[0].length);
      const close = TEXT_EDGE_CLOSE.exec(rest);
      if (close) {
        const end = i + textEdge[0].length + close.index + close[0].length;
        out += line.slice(i, end);
        i = end;
        continue;
      }
    }
    // 線の文字 -->|…|
    if (ch === "|" && EDGE_END.test(out.trimEnd())) {
      const end = line.indexOf("|", i + 1);
      if (end < 0) return line;
      const label = line.slice(i + 1, end);
      out += `|${label.trim().startsWith('"') || label.trim() === "" ? label : quote(label.trim())}|`;
      i = end + 1;
      continue;
    }
    // ID の直後の箱の形
    if (i > 0 && ID_CHAR.test(line[i - 1] ?? "")) {
      const shape = SHAPES.find(([open]) => line.startsWith(open, i));
      if (shape) {
        const [open, close] = shape;
        const end = findClose(line, i + open.length, close);
        if (end < 0) return line;
        out += open + quoteLabel(open, line.slice(i + open.length, end)) + close;
        i = end + close.length;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * 描けなかった flowchart の文を、subgraph の題名・箱の中身・線の |…| の文字を引用符で囲んだ文にする。
 * flowchart でない図・直すところのない図は、そのままの文を返す（呼ぶ側は、元と同じなら描き直さない）
 */
export function repairMermaid(code: string): string {
  const lines = code.replace(/\r\n?/g, "\n").split("\n");
  // 前書き（--- … ---）とコメントを飛ばした最初の行で、図の種類を見る
  let start = 0;
  if (lines[0]?.trim() === "---") {
    const end = lines.findIndex((l, n) => n > 0 && l.trim() === "---");
    if (end < 0) return code;
    start = end + 1;
  }
  while (start < lines.length && (lines[start]?.trim() === "" || lines[start]?.trim().startsWith("%%"))) start += 1;
  if (!FLOWCHART_HEAD.test(lines[start] ?? "")) return code;

  let subgraphs = 0;
  let changed = false;
  const fixed = lines.map((line, n) => {
    if (n <= start || SKIP_LINE.test(line)) return line;
    const sub = SUBGRAPH_LINE.exec(line);
    let next: string;
    if (sub) {
      const [, head = "", title = "", tail = ""] = sub;
      subgraphs += 1;
      next = title.startsWith('"') || PLAIN_ID.test(title) || ID_WITH_TITLE.test(title) ? line : `${head}kickoff_sg${subgraphs}[${quote(title)}]${tail}`;
    } else {
      next = repairLine(line);
    }
    if (next !== line) changed = true;
    return next;
  });
  return changed ? fixed.join("\n") : code;
}
