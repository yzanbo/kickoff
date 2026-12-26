// Git の管理フォルダ（.git/worktrees/<名前>）の中だけにあるもの。変更の数にもブランチのコミットにも出ないのに、ワークツリーと一緒に消える
import fs from "node:fs/promises";
import path from "node:path";
import { git } from "@/foundation/core/workplace/git";
import { adminDirOf } from "./discard";

/** 途中の操作の跡（預けた変更のあるものを先に見る。git rebase --autostash などは、コミットしていない変更をここに預ける） */
const UNFINISHED = [
  { at: "rebase-merge/autostash", text: "途中の rebase が預かっている変更" },
  { at: "rebase-apply/autostash", text: "途中の rebase が預かっている変更" },
  { at: "MERGE_AUTOSTASH", text: "途中のマージが預かっている変更" },
  { at: "rebase-merge", text: "途中の rebase" },
  { at: "rebase-apply", text: "途中の rebase" },
];

/** あるか（調べられなければ投げる） */
const exists = (p: string): Promise<boolean> =>
  fs.stat(p).then(
    () => true,
    (e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT" || e.code === "ENOTDIR") return false;
      throw e;
    },
  );

/** サブモジュールのリポジトリ（名前に「/」を含むものはさらに下に、サブモジュールの中のサブモジュールは、その modules の中にある） */
async function submodulesIn(dir: string, prefix = ""): Promise<{ name: string; dir: string }[]> {
  if (!(await exists(dir))) return [];
  const found: { name: string; dir: string }[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const one = { name: `${prefix}${entry.name}`, dir: path.join(dir, entry.name) };
    if (await exists(path.join(one.dir, "HEAD"))) found.push(one, ...(await submodulesIn(path.join(one.dir, "modules"), `${one.name}/`)));
    else found.push(...(await submodulesIn(one.dir, `${one.name}/`)));
  }
  return found;
}

/** リモートの記録からたどれないコミットの説明（退避したものも。なければ null） */
async function unsentIn({ name, dir }: { name: string; dir: string }): Promise<string | null> {
  const count = await git(dir).text(["--git-dir", dir, "rev-list", "--count", "--all", "--not", "--remotes"]).catch(() => null);
  if (count === null) return `サブモジュール ${name}（コミットを調べられませんでした）`;
  return count === "0" ? null : `サブモジュール ${name} の、どこにも送っていないコミット ${count} 個`;
}

/** 管理フォルダの中だけにあるもの（画面に出す文。なければ空）。調べられなければ投げる */
export async function adminOnlyIn(root: string): Promise<string[]> {
  const admin = await adminDirOf(root);
  const unfinished = await Promise.all(UNFINISHED.map(async ({ at, text }) => ((await exists(path.join(admin, at))) ? text : null)));
  const unsent = await Promise.all((await submodulesIn(path.join(admin, "modules"))).map(unsentIn));
  // 預けた変更と、その rebase は 1 つの跡なので、初めの 1 つだけ
  return [unfinished.find((text) => text !== null) ?? null, ...unsent].filter((text) => text !== null);
}
