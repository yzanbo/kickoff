// DB クライアントの開いているタブ（置き場所ごとに保存する）。書き換えはいつも保存のいまの値から（描いたときの値を閉じ込めない。非同期のあとに古い並びで上書きしない）
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/database/ui/storage";
import type { DbClientTabs } from "@/features/database/ui/dbClientTabs";

export function useDbClientTabs(surfaceKey: string): { state: DbClientTabs; update(fn: (s: DbClientTabs) => DbClientTabs): { before: DbClientTabs; after: DbClientTabs } } {
  const key = storage.settings.tabs(surfaceKey);
  const [state] = useSetting(key);
  const update = (fn: (s: DbClientTabs) => DbClientTabs) => {
    const before = readSetting(key);
    const after = fn(before);
    writeSetting(key, after);
    return { before, after };
  };
  return { state, update };
}
