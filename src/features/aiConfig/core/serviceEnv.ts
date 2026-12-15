// aiConfig サービスが参照する環境読み取り補助（CLI 有無一覧・Git 無視フォルダ一覧）
import { PROVIDER_IDS, type ProviderId } from "@shared/settings/types";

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
