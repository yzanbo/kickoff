// 消すワークツリーの Docker の組の名前。名前は「元の名前-ブランチ名」だけで決まるので、別のリポジトリのワークツリーと同じになることがある
import { existsSync } from "node:fs";
import type { WorktreeStores } from "@/features/worktrees/core/db/stores";
import { isInside } from "@/foundation/core/system/paths";
import { missingVolumeOf } from "@/foundation/core/workplace/folderState";

export interface ComposeNames {
  /** このワークツリーだけの組 */
  own: string[];
  /** ほかのワークツリー（path）も使う組。下ろすと、そちらのコンテナとデータまで消える */
  shared: { name: string; path: string }[];
}

/** root = 消すワークツリーの一番上 / folders = その中の、覚えを一緒に片付ける作業場所。もうないワークツリーの古い覚えは数えない（ディスクが外れているだけのものは数える） */
export async function composeNamesFor(envs: Pick<WorktreeStores["worktreeEnvs"], "list">, root: string, folders: readonly string[]): Promise<ComposeNames> {
  const all = envs.list().map((env) => ({ path: env.path, names: env.compose_names.map((c) => c.name) }));
  const mine = [...new Set(all.filter((env) => folders.includes(env.path)).flatMap((env) => env.names))];
  const shared: ComposeNames["shared"] = [];
  for (const { path, names } of all) {
    const same = names.filter((name) => mine.includes(name) && !shared.some((s) => s.name === name));
    if (same.length === 0 || isInside(root, path)) continue;
    if (existsSync(path) || (await missingVolumeOf(path)) !== null) shared.push(...same.map((name) => ({ name, path })));
  }
  return { own: mine.filter((name) => !shared.some((s) => s.name === name)), shared };
}
