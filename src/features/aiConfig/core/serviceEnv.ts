// aiConfig サービスが参照する環境読み取り補助（CLI 有無一覧・Git 無視フォルダ一覧）
import { PROVIDER_IDS, type ProviderId } from "@shared/settings/types";
import { toApiPath } from "@/foundation/core/system/paths";
import { git, nulList } from "@/foundation/core/workplace/git";
import { isGitWorkTree } from "@/foundation/core/workplace/reads";

/** 各 AI の CLI が入っているかを非同期でまとめる補助 */
export async function readInstalledProviders(
  providers: Record<ProviderId, { status(): Promise<{ installed: boolean }> }>,
): Promise<Record<ProviderId, boolean>> {
  const entries = await Promise.all(
    PROVIDER_IDS.map(async (id) => {
      try {
        const s = await providers[id].status();
        return [id, s.installed === true] as const;
      } catch {
        return [id, false] as const;
      }
    }),
  );
  return Object.fromEntries(entries) as Record<ProviderId, boolean>;
}

/** Git が無視するフォルダ一覧（サブフォルダ内の指示文書探索から除くため。ファイルは除かない） */
export async function readGitIgnoredDirs(workdir: string): Promise<Set<string>> {
  const ignored = new Set<string>();
  if (!(await isGitWorkTree(workdir))) return ignored;
  try {
    const out = await git(workdir).run(["ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z"]);
    for (const p of nulList(out)) {
      if (p.endsWith("/")) ignored.add(toApiPath(p.slice(0, -1)));
    }
  } catch {
    // 読めないフォルダは既定の除外リストのみで動かす
  }
  return ignored;
}
