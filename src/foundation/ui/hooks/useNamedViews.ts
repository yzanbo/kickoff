import { openViewList, type NamedView } from "@/foundation/ui/lib/namedViews";
import type { Setting, StoredView } from "@/foundation/ui/storage";
import { useSetting } from "./useSetting";

/** 設定 setting に保存したビューの一覧と操作（中身の読み方 parse は、ビューの種類ごと） */
export function useNamedViews<S extends StoredView["state"]>(setting: Setting<readonly StoredView[]>, parse: (list: readonly StoredView[]) => NamedView<S>[]) {
  const [stored, setStored] = useSetting(setting);
  return openViewList(stored, parse, (edit) => setStored(edit(parse(stored))));
}
