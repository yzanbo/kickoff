import { readSetting, writeSetting, type Setting } from "./settings";

/** 設定のキー → 最後に書いた保存（turn は頼んだ順の番号、text は書いたあとの保存する文字） */
const written = new Map<string, { turn: number; text: string | null }>();
let turns = 0;

/** いまの値の、保存する文字（値どうしは文字で比べる。配列などは、中身が同じでも参照が違うことがあるため） */
const textOf = <T>(setting: Setting<T>): string | null => setting.encode(readSetting(setting));

/**
 * 保存できてから、画面の設定を書く（失敗したら、設定に触らずに投げる）。先に書くと、答えが届くまで違う並びが見え、失敗したときに戻す手間も要る。
 * 待つ間に、あとから頼んだ保存がもう書いていたとき・利用者が選び直していたときは、その値を残す
 */
export async function writeSettingAfter<T>(setting: Setting<T>, value: T, save: () => Promise<unknown>): Promise<void> {
  const turn = ++turns;
  const before = textOf(setting);
  const seen = written.get(setting.key);
  await save();
  const last = written.get(setting.key);
  if (last && last.turn > turn) return;
  // 待つ間に、前に頼んだ保存が書いていれば、その値は上書きしてよい
  if (textOf(setting) !== (last && last !== seen ? last.text : before)) return;
  writeSetting(setting, value);
  written.set(setting.key, { turn, text: textOf(setting) });
}
