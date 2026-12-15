// JSON / JSONC / TOML 形式の秘密の値の位置検出（secrets.ts から切り出し・純粋）

/** 伏せる文字の範囲（文字列の UTF-16 インデックス。[start, end)） */
export interface SecretSpan {
  start: number;
  end: number;
  kind: "env" | "key_name" | "token_pattern" | "inline_assignment";
}

/** 名前を語（小文字）の配列に分ける（camelCase・snake_case・kebab-case・区切り記号） */
export function splitIdentifierWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

const SECRET_TAIL_WORDS = new Set(["token", "secret", "password", "passwd", "pwd", "credential", "credentials", "apikey", "authtoken", "accesstoken", "refreshtoken", "privatekey", "secretkey"]);
const SECRET_KEY_PREFIXES = new Set(["api", "secret", "access", "private", "auth", "client", "signing", "master", "encryption", "bearer", "oauth", "webhook", "session", "service"]);
const NON_SECRET_SUFFIXES = new Set([
  "helper", "path", "file", "dir", "url", "uri", "endpoint", "header", "name", "field", "env", "var",
  "enabled", "enable", "disable", "disabled", "mode", "type", "format", "length", "size", "ttl", "timeout",
  "expiry", "expires", "count", "limit", "max", "min", "prompt", "hint", "label", "description", "source",
  "provider", "issuer", "scope", "scopes", "version", "id", "ids", "command", "cmd", "script",
]);

/** キーの名前が秘密の値を指すか（語で区切って判定） */
export function isSecretKeyName(key: string): boolean {
  const words = splitIdentifierWords(key);
  if (words.length === 0) return false;
  const last = words[words.length - 1]!;
  if (NON_SECRET_SUFFIXES.has(last)) return false;
  if (SECRET_TAIL_WORDS.has(last)) return true;
  if (last === "key" && words.length >= 2 && SECRET_KEY_PREFIXES.has(words[words.length - 2]!)) return true;
  if (last === "authorization") return true;
  return false;
}

function scanTomlString(text: string, start: number): { contentStart: number; contentEnd: number; nextPos: number } | null {
  const ch = text[start];
  if (ch !== '"' && ch !== "'") return null;
  const quote3 = ch.repeat(3);
  if (text.startsWith(quote3, start)) {
    const contentStart = start + 3;
    let i = contentStart;
    while (i < text.length) {
      if (ch === '"' && text[i] === "\\") {
        i += 2;
        continue;
      }
      if (text.startsWith(quote3, i)) return { contentStart, contentEnd: i, nextPos: i + 3 };
      i++;
    }
    const end = Math.min(i, text.length);
    return { contentStart, contentEnd: end, nextPos: end };
  }
  const contentStart = start + 1;
  let i = contentStart;
  while (i < text.length && text[i] !== "\n" && text[i] !== "\r") {
    if (ch === '"' && text[i] === "\\") {
      i += 2;
      continue;
    }
    if (text[i] === ch) return { contentStart, contentEnd: i, nextPos: i + 1 };
    i++;
  }
  const end = Math.min(i, text.length);
  return { contentStart, contentEnd: end, nextPos: end };
}

function skipTomlSpacesAndComments(text: string, pos: number, skipNewline: boolean): number {
  let i = pos;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === " " || ch === "\t" || (skipNewline && (ch === "\n" || ch === "\r"))) {
      i++;
    } else if (ch === "#") {
      const nl = text.indexOf("\n", i + 1);
      if (nl === -1) return text.length;
      i = skipNewline ? nl + 1 : nl;
      if (!skipNewline) return i;
    } else {
      break;
    }
  }
  return i;
}

/** プレースホルダ参照（${ENV_VAR} や $ENV_VAR）は秘密の実値ではないので伏せない */
export function isPlaceholderValue(val: string): boolean {
  const trimmed = val.trim();
  return !trimmed || /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(trimmed) || /^\$[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed);
}

/** TOML のドット区切りを含むキーを読み、末尾の名前と途中に env 階があるかを返す */
function readTomlKey(text: string, start: number): { keyName: string; hasEnvAncestor: boolean; nextPos: number } | null {
  let i = start;
  let raw = "";
  let hasEnvAncestor = false;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '"' || ch === "'") {
      const str = scanTomlString(text, i);
      if (!str) break;
      raw = text.slice(str.contentStart, str.contentEnd);
      i = str.nextPos;
    } else if (/[A-Za-z0-9_.-]/.test(ch)) {
      const s = i;
      while (i < text.length && /[A-Za-z0-9_.-]/.test(text[i]!)) i++;
      const parts = text.slice(s, i).split(".");
      if (parts.slice(0, -1).some((p) => splitIdentifierWords(p).at(-1) === "env")) hasEnvAncestor = true;
      raw = parts.at(-1) ?? "";
    } else if (ch === " " || ch === "\t") {
      const peek = skipTomlSpacesAndComments(text, i, false);
      if (text[peek] === ".") {
        i = peek + 1;
        continue;
      }
      break;
    } else {
      break;
    }
    const after = skipTomlSpacesAndComments(text, i, false);
    if (text[after] === ".") {
      if (splitIdentifierWords(raw).at(-1) === "env") hasEnvAncestor = true;
      i = skipTomlSpacesAndComments(text, after + 1, false);
      continue;
    }
    return { keyName: raw, hasEnvAncestor, nextPos: after };
  }
  return raw ? { keyName: raw, hasEnvAncestor, nextPos: i } : null;
}

function scanTomlInlineTable(text: string, openBrace: number, envMode: boolean, spans: SecretSpan[]): number {
  let i = openBrace + 1;
  while (i < text.length) {
    i = skipTomlSpacesAndComments(text, i, true);
    if (i >= text.length) break;
    if (text[i] === "}") return i + 1;
    if (text[i] === ",") {
      i++;
      continue;
    }
    const key = readTomlKey(text, i);
    if (!key) {
      i++;
      continue;
    }
    i = skipTomlSpacesAndComments(text, key.nextPos, true);
    if (text[i] !== "=") continue;
    i = skipTomlSpacesAndComments(text, i + 1, true);
    const ch = text[i];
    const inEnv = envMode || key.hasEnvAncestor;
    if (ch === '"' || ch === "'") {
      const str = scanTomlString(text, i);
      if (!str) {
        i++;
        continue;
      }
      const val = text.slice(str.contentStart, str.contentEnd);
      if ((inEnv || isSecretKeyName(key.keyName)) && !isPlaceholderValue(val)) {
        spans.push({ start: str.contentStart, end: str.contentEnd, kind: inEnv ? "env" : "key_name" });
      }
      i = str.nextPos;
    } else if (ch === "{") {
      const childEnv = inEnv || splitIdentifierWords(key.keyName).at(-1) === "env";
      i = scanTomlInlineTable(text, i, childEnv, spans);
    } else if (ch === "[") {
      i = skipTomlBracketed(text, i);
    } else {
      while (i < text.length && text[i] !== "," && text[i] !== "}" && text[i] !== "\n") i++;
    }
  }
  return i;
}

function skipTomlBracketed(text: string, start: number): number {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "#") {
      const nl = text.indexOf("\n", i + 1);
      i = nl === -1 ? text.length : nl + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const str = scanTomlString(text, i);
      i = str ? str.nextPos : i + 1;
      continue;
    }
    if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth <= 0) return i + 1;
    }
    i++;
  }
  return i;
}

/** TOML から […env] セクション・インラインテーブル env = { … }・秘密名キー・エスケープ付き文字列の値を拾う */
export function findTomlSecretSpans(text: string): SecretSpan[] {
  const spans: SecretSpan[] = [];
  let inEnvSection = false;
  let i = 0;
  while (i < text.length) {
    i = skipTomlSpacesAndComments(text, i, true);
    if (i >= text.length) break;
    if (text[i] === "[") {
      const close = text.indexOf("]", i + 1);
      const nl = text.indexOf("\n", i + 1);
      if (close > i + 1 && (nl === -1 || close < nl)) {
        const header = text.slice(i + 1, close).replace(/^\[|\]$/g, "").trim();
        const segs = header.split(".").map((s) => s.trim().replace(/^["']|["']$/g, ""));
        inEnvSection = segs.some((s) => splitIdentifierWords(s).at(-1) === "env");
        i = close + 1;
        continue;
      }
    }
    const key = readTomlKey(text, i);
    if (!key || text[key.nextPos] !== "=") {
      const nl = text.indexOf("\n", i);
      i = nl === -1 ? text.length : nl + 1;
      continue;
    }
    const valPos = skipTomlSpacesAndComments(text, key.nextPos + 1, false);
    const ch = text[valPos];
    const inEnv = inEnvSection || key.hasEnvAncestor;
    if (ch === '"' || ch === "'") {
      const str = scanTomlString(text, valPos);
      if (str) {
        const val = text.slice(str.contentStart, str.contentEnd);
        if ((inEnv || isSecretKeyName(key.keyName)) && !isPlaceholderValue(val)) {
          spans.push({ start: str.contentStart, end: str.contentEnd, kind: inEnv ? "env" : "key_name" });
        }
        i = str.nextPos;
        continue;
      }
    } else if (ch === "{") {
      const childEnv = inEnv || splitIdentifierWords(key.keyName).at(-1) === "env";
      i = scanTomlInlineTable(text, valPos, childEnv, spans);
      continue;
    } else if (ch === "[") {
      i = skipTomlBracketed(text, valPos);
      continue;
    }
    const nl = text.indexOf("\n", valPos);
    i = nl === -1 ? text.length : nl + 1;
  }
  return spans;
}
