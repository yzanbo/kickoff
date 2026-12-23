import { readSetting, writeSetting, type Setting } from "./settings";

/** 設定のキー → 最後に書いた保存（turn は頼んだ順の番号、value は書いたあとに読める値） */
const written = new Map<string, { turn: number; value: unknown }>();
let turns = 0;

/**
 * 保存できてから、画面の設定を書く（失敗したら、設定に触らずに投げる）。先に書くと、答えが届くまで違う並びが見え、失敗したときに戻す手間も要る。
 * 待つ間に、あとから頼んだ保存がもう書いていたとき・利用者が選び直していたときは、その値を残す
 */
export async function writeSettingAfter<T extends string | number | boolean>(setting: Setting<T>, value: T, save: () => Promise<unknown>): Promise<void> {
  const turn = ++turns;
  const before = readSetting(setting);
  const seen = written.get(setting.key);
  await save();
  const last = written.get(setting.key);
  if (last && last.turn > turn) return;
  // 待つ間に、前に頼んだ保存が書いていれば、その値は上書きしてよい
  if (readSetting(setting) !== (last && last !== seen ? last.value : before)) return;
  writeSetting(setting, value);
  written.set(setting.key, { turn, value: readSetting(setting) });
}
