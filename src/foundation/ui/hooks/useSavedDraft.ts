import { useEffect, useState } from "react";
import { readSetting, writeSetting, type Setting } from "@/foundation/ui/storage";
import { nextDraft, shownText, showsUnsaved } from "@/foundation/ui/lib/savedDraft";
import { useSetting } from "./useSetting";

/**
 * 保存した値のある欄（圧縮指示など）の書きかけ。書くたびに setting（storage の draftText）へ残し、欄が外れても戻す。
 * 保存した値と同じになったら（書き戻した・保存できた）書きかけを消す。欄を出したときに書きかけが残っていれば unsaved（「保存していない書きかけ」を出す）。
 * discard は「やめる」（書きかけを消して保存した値に戻す）
 */
export function useSavedDraft(setting: Setting<string | null>, saved: string) {
  const [draft, setDraft] = useSetting(setting);
  // 欄を出したときに書きかけが残っていたか（残す先が替わったら、その先で数え直す）
  const [restored, setRestored] = useState(() => ({ key: setting.key, on: readSetting(setting) !== null }));
  if (restored.key !== setting.key) setRestored({ key: setting.key, on: draft !== null });
  // 保存できた・ほかで同じ値になったら、書きかけを残さない
  useEffect(() => {
    if (draft !== null && draft === saved) writeSetting(setting, null);
  }, [draft, saved, setting]);
  return {
    text: shownText(draft, saved),
    setText: (text: string) => setDraft(nextDraft(text, saved)),
    /** 保存した値と違うまま、欄を出したときから残っている書きかけ */
    unsaved: showsUnsaved(restored.on, draft, saved),
    // 捨てたら（保存したときも）、そのあと書き始めた文は「残っていた書きかけ」ではない
    discard: () => {
      setDraft(null);
      setRestored({ key: setting.key, on: false });
    },
  };
}
