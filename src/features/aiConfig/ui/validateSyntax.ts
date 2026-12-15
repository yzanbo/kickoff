// 保存前の書き方の誤りの検査（JSON・JSONC・TOML）。Copilot などの JSONC のコメントと末尾カンマは誤りにしない
import { parse as parseToml } from "smol-toml";
import type { AiConfigFormat } from "@shared/aiConfig/types";

export interface SyntaxErrorInfo {
  message: string;
  line: number | null;
  column: number | null;
}

function positionToLineCol(text: string, pos: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(pos, text.length));
  const head = text.slice(0, clamped);
  const lines = head.split("\n");
  return { line: lines.length, column: lines[lines.length - 1]!.length + 1 };
}

/** JSONC から文字列外のコメント（未閉じ /* は誤り）と文字列外の末尾カンマを除去する（行・列番号を保つ） */
function stripJsonc(text: string): { ok: true; text: string } | { ok: false; error: SyntaxErrorInfo } {
  let noComments = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      noComments += ch;
      if (ch === "\\" && i + 1 < text.length) noComments += text[++i]!;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      noComments += ch;
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") {
      noComments += "  ";
      i += 2;
      while (i < text.length && text[i] !== "\n") {
        noComments += " ";
        i++;
      }
      if (i < text.length) noComments += "\n";
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      const startPos = i;
      noComments += "  ";
      i += 2;
      let closed = false;
      while (i < text.length) {
        if (text[i] === "*" && text[i + 1] === "/") {
          noComments += "  ";
          i += 1;
          closed = true;
          break;
        }
        noComments += text[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (!closed) {
        const { line, column } = positionToLineCol(text, startPos);
        return { ok: false, error: { message: "ブロックコメント（/* ... */）が閉じられていません", line, column } };
      }
      continue;
    }
    noComments += ch;
  }

  // 文字列リテラルの外側にある末尾カンマだけを空白に置き換える（文字位置をずらさない）
  let out = "";
  inString = false;
  for (let i = 0; i < noComments.length; i++) {
    const ch = noComments[i]!;
    if (inString) {
      out += ch;
      if (ch === "\\" && i + 1 < noComments.length) out += noComments[++i]!;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < noComments.length && /\s/.test(noComments[j]!)) j++;
      if (noComments[j] === "}" || noComments[j] === "]") {
        out += " ";
        continue;
      }
    }
    out += ch;
  }
  return { ok: true, text: out };
}

/** 形式に応じて書き方の誤りを返す（正しければ null） */
export function validateConfigSyntax(content: string, format: AiConfigFormat): SyntaxErrorInfo | null {
  if (format === "json" || format === "jsonc") {
    let target = content;
    if (format === "jsonc") {
      const stripped = stripJsonc(content);
      if (!stripped.ok) return stripped.error;
      target = stripped.text;
    }
    try {
      JSON.parse(target);
      return null;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const posMatch = /position\s+(\d+)/i.exec(msg);
      const lineMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(msg);
      if (lineMatch) {
        return { message: msg, line: Number(lineMatch[1]), column: Number(lineMatch[2]) };
      }
      if (posMatch) {
        const { line, column } = positionToLineCol(target, Number(posMatch[1]));
        return { message: msg, line, column };
      }
      return { message: msg, line: null, column: null };
    }
  }
  if (format === "toml") {
    try {
      parseToml(content);
      return null;
    } catch (e) {
      const err = e as { message?: string; line?: number; column?: number };
      return {
        message: err.message ?? String(e),
        line: typeof err.line === "number" ? err.line : null,
        column: typeof err.column === "number" ? err.column : null,
      };
    }
  }
  return null;
}
