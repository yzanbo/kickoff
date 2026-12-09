import { confirm, type ConfirmOptions } from "./ask";
import { readSetting, writeSetting, type Setting } from "@/foundation/ui/storage";

/** 「次からは確かめない」のチェック（label は「次からは確かめずに削除する」など。backIn はそれを戻せる設定の節の名前） */
export interface SkipCheck {
  label: string;
  backIn: string;
}

/**
 * 確かめのダイアログに「次からは確かめない」のチェックを添えて聞く（やめたら false）。setting が切ってあれば聞かずに true。
 * チェックして実行したら setting を切る（戻す所は各機能の設定の画面なので、チェックの文にその節の名前を添える）
 */
export async function confirmUnlessSkipped(setting: Setting<boolean>, options: ConfirmOptions, skip: SkipCheck): Promise<boolean> {
  if (!readSetting(setting)) return true;
  const answer = await confirm({ ...options, checks: [{ label: `${skip.label}（設定の「${skip.backIn}」で戻せます）` }] });
  if (!answer) return false;
  if (answer.checked[0]) writeSetting(setting, false);
  return true;
}
