import { openViewList, type NamedView } from "@/foundation/ui/lib/namedViews";
import { readSetting, writeSetting, type Setting, type StoredView } from "@/foundation/ui/storage";
import { useSetting } from "./useSetting";

type StoredList = readonly StoredView[];
type ParseViews<S> = (list: StoredList) => NamedView<S>[];

/**
 * 設定 setting に保存したビューを開く（stored は、いま描いている一覧）。変更は、いつも「いま保存してある一覧」に加える
 * （描いたときの一覧から作ると、読めないビューと、確かめを待つ間に別のウィンドウで足したビューが消える）
 */
export const openStoredViews = <S extends StoredView["state"]>(setting: Setting<StoredList>, stored: StoredList, parse: ParseViews<S>) =>
  openViewList(stored, parse, (edit) => void writeSetting(setting, edit(readSetting(setting))));

/** 設定 setting に保存したビューの一覧と操作（中身の読み方 parse は、ビューの種類ごと） */
export function useNamedViews<S extends StoredView["state"]>(setting: Setting<StoredList>, parse: ParseViews<S>) {
  const [stored] = useSetting(setting);
  return openStoredViews(setting, stored, parse);
}
