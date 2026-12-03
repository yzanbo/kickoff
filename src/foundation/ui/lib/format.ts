// 数・パスの表示

/** パスの最後の名前（"/a/b/c.ts" → "c.ts"。区切りがなければそのまま、末尾が / なら空） */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/**
 * パスを、最後の名前とその親フォルダに分ける（一覧で「名前」と「場所」を分けて見せる）。
 * "src/a/b.ts" → { name: "b.ts", dir: "src/a" }。区切りがなければフォルダは空、ルートの直下ならフォルダは "/"。末尾の / は除いて分ける
 */
export function splitPath(path: string): { name: string; dir: string } {
  const trimmed = path.length > 1 ? path.replace(/\/+$/, "") : path;
  const i = trimmed.lastIndexOf("/");
  if (i < 0) return { name: trimmed, dir: "" };
  return { name: trimmed.slice(i + 1), dir: i === 0 ? "/" : trimmed.slice(0, i) };
}

/** 246000 → "246k"、1000000 → "1m" */
export function formatTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  const m = n / 1_000_000;
  return `${Number.isInteger(m) ? m : m.toFixed(1)}m`;
}

/** 件数バッジの文字。2 桁に収まらない件数は「99+」 */
export const formatBadgeCount = (count: number): string => (count > 99 ? "99+" : String(count));

/** 名前に続ける言葉（欧文で終わる名前のあとは空白を入れる: 「Safari で開く」「全 GitHub を開く」「全ノートを開く」） */
export const afterName = (name: string, rest: string): string => (/[A-Za-z]$/.test(name) ? `${name} ${rest}` : `${name}${rest}`);
