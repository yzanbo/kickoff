// ディスクに書いてある名前を引く。macOS は大文字・小文字や濁点の分け方だけが違う名前でも同じものを開くが、DB のパスや一覧は文字のまま比べるので、
// 渡された書き方のまま覚えると、同じものを別のものとみなす
import fs from "node:fs/promises";
import path from "node:path";

const lstatOrNull = (abs: string) => fs.lstat(abs).catch(() => null);

/**
 * フォルダ dir の中の、name で開けるものの、ディスクに書いてある名前（なければ null。リンクはたどらない）。
 * 書き方の違うものは実体で見分ける: 「ß」と「ss」のように文字では分からない組があり、大文字・小文字を区別するディスクでは、書き方だけが違う別のものがある
 */
export async function nameOnDisk(dir: string, name: string): Promise<string | null> {
  const found = await lstatOrNull(path.join(dir, name));
  if (!found) return null;
  // 一覧を読めない権限のフォルダでも、中のものは開ける
  const names = await fs.readdir(dir).catch(() => [name]);
  if (names.includes(name)) return name;
  for (const n of names) {
    const stat = await lstatOrNull(path.join(dir, n));
    if (stat?.ino === found.ino && stat.dev === found.dev) return n;
  }
  return name;
}

/** root からの相対パス rel の、親のフォルダをディスクに書いてある名前に直す（まだないフォルダからあとと、最後の名前はそのまま。「..」や空の階層があれば、断るのは使う側なので直さない） */
export async function withParentOnDisk(root: string, rel: string): Promise<string> {
  const parts = rel.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return rel;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const name = await nameOnDisk(path.join(root, ...parts.slice(0, i)), parts[i] ?? "");
    if (name === null) break;
    parts[i] = name;
  }
  return parts.join("/");
}
