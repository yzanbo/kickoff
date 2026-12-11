// ワークツリーに写した .env の書き換え（純粋な関数）: 接続先のポートを範囲の番号にし、後ろに Kickoff の区切りを足す
import { parseEnvLine, unquoteEnv } from "@shared/foundation/envFile";
import { isLocalHost } from "@shared/foundation/net";

export const KICKOFF_BLOCK_START = "# >>> Kickoff";
export const KICKOFF_BLOCK_END = "# <<< Kickoff";

/** URL の中の「スキーム://（ユーザー@）ホスト:ポート」 */
const URL_PORT = /([a-z][a-z0-9+.-]*:\/\/)((?:[^\s@/"'#?]*@)?)(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9._-]+):(\d{1,5})(?=[/?#"'\s,;]|$)/gi;
/** 名前が _PORT で終わる変数の値（囲み・行末のコメントがあってもよい） */
const PORT_VALUE = /^(["']?)(\d{1,5})\1(\s+#.*)?\s*$/;

const hostOf = (raw: string) => raw.replace(/^\[|\]$/g, "");

/** 行ごとに Kickoff の区切りの中か（始まりと終わりの行も中）を付けて fn を呼び、返した行（null は落とす）でつなぎ直す */
function mapLines(text: string, fn: (line: string, inside: boolean) => string | null): string {
  let inside = false;
  const out: string[] = [];
  for (const line of text.split("\n")) {
    const start = line.startsWith(KICKOFF_BLOCK_START);
    const end = !start && inside && line.startsWith(KICKOFF_BLOCK_END);
    if (start) inside = true;
    const mapped = fn(line, inside);
    if (end) inside = false;
    if (mapped !== null) out.push(mapped);
  }
  return out.join("\n");
}

/** Kickoff の区切りの外の行だけを fn で書き換える（区切りの中はそのまま） */
export function mapOutsideBlock(text: string, fn: (line: string) => string): string {
  return mapLines(text, (line, inside) => (inside ? line : fn(line)));
}

/** Kickoff の区切り（前に書いたもの）を外す */
export function withoutKickoffBlock(text: string): string {
  return mapLines(text, (line, inside) => (inside ? null : line));
}

/** 後ろに Kickoff の区切りを足す（前の区切りは外してから。終わりは改行 1 つ） */
export function withKickoffBlock(text: string, header: string, lines: readonly string[]): string {
  const body = withoutKickoffBlock(text).replace(/\n+$/, "");
  const block = [`${KICKOFF_BLOCK_START}（${header}）`, ...lines, KICKOFF_BLOCK_END].join("\n");
  return body ? `${body}\n\n${block}\n` : `${block}\n`;
}

export interface EnvPortRewrite {
  text: string;
  /** 書き換えた変数 */
  rewritten: string[];
  /** 書き換えたあとも本体の番号が残っている変数（変わった形。手順では直せない） */
  leftovers: string[];
  /** この Mac の中の URL で、Docker の番号でないポートのもの（アプリ自身の URL・ログインの戻り先かもしれない） */
  localUrls: string[];
}

/**
 * 接続先のポートを書き換える: URL の中のポート（この Mac の中のホストだけ）と、名前が _PORT で終わる変数のうち、
 * 本体の Docker の公開ポート（portMap のキー）と同じ番号のものを、範囲の番号（portMap の値）にする。Kickoff の区切りの中は見ない
 */
export function rewriteEnvPorts(text: string, portMap: ReadonlyMap<number, number>): EnvPortRewrite {
  const rewritten: string[] = [];
  const leftovers: string[] = [];
  const localUrls: string[] = [];
  const rangePorts = new Set(portMap.values());
  const out = mapOutsideBlock(text, (line) => {
    const m = parseEnvLine(line);
    if (!m) return line;
    const { head, key, eq, value: raw } = m;
    let value = raw;
    if (/_PORT$/i.test(key)) {
      const pm = PORT_VALUE.exec(value);
      const to = pm ? portMap.get(Number(pm[2])) : undefined;
      if (pm && to !== undefined) value = `${pm[1]}${to}${pm[1]}${pm[3] ?? ""}`;
    }
    let sawLocalUrl = false;
    value = value.replace(URL_PORT, (all, scheme: string, user: string, host: string, port: string) => {
      if (!isLocalHost(hostOf(host))) return all;
      const to = portMap.get(Number(port));
      if (to === undefined) {
        if (!rangePorts.has(Number(port))) sawLocalUrl = true;
        return all;
      }
      return `${scheme}${user}${host}:${to}`;
    });
    if (value !== raw) rewritten.push(key);
    if (sawLocalUrl) localUrls.push(key);
    for (const original of portMap.keys()) {
      const left = new RegExp(`(^|[^0-9]):${original}(?![0-9])`).test(value) || (/PORT/i.test(key) && new RegExp(`(^|[^0-9])${original}(?![0-9])`).test(value));
      if (left) {
        leftovers.push(key);
        break;
      }
    }
    return `${head}${key}${eq}${value}`;
  });
  return { text: out, rewritten, leftovers, localUrls };
}

/** コメントにした行の終わりの印 */
const COMMENTED_MARK = "  # Kickoff が下の区切りで決め直しています";

/**
 * Kickoff の区切りで決め直す変数（COMPOSE_PROJECT_NAME など）を、区切りの外ではコメントにする（同じ名前が 2 回あると、どちらが効くか分かりにくいため）。
 * 前の値を返す（COMPOSE_FILE の並びを引き継ぐ）
 */
export function commentOutKeys(text: string, keys: readonly string[]): { text: string; values: Map<string, string> } {
  const values = new Map<string, string>();
  const out = mapOutsideBlock(text, (line) => {
    // 前にコメントにした行（作り直すときも、元の値を引き継ぐ）
    const done = line.startsWith("# ") && line.endsWith(COMMENTED_MARK) ? parseEnvLine(line.slice(2, -COMMENTED_MARK.length)) : null;
    const m = done ?? parseEnvLine(line);
    if (!m || !keys.includes(m.key)) return line;
    values.set(m.key, unquoteEnv(m.value.replace(/\s+#.*$/, "").trim()));
    return done ? line : `# ${line.trim()}${COMMENTED_MARK}`;
  });
  return { text: out, values };
}
