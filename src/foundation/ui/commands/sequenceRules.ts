// 2 回押すキーを付ける前の守り（keyRules.ts の judgeKeys が呼ぶ）。
// 付けられるのは、どこでも効く操作だけ（その場所だけで効く操作は文字の入力とぶつかる）・1〜9 をまとめない操作だけ。
// 2 つ続けるキーの 1 つ目は ⌘・⌥・⌃ のどれかと一緒に押すキーだけ（文字を打つたびに次のキーを待たないように）。2 つ目に Esc は使えない（待つのをやめるキー）。
// 1 つ目は殻がほかのどのキーより先に受けるので、ほかの操作の 1 回押しのキーと同じ 1 つ目はぶつかる（場所が分かれていても。逆も同じ）
import { hasDigits, isCommand, type KeyEntry } from "./commands";
import { keyLabel, splitCombo, type KeyCombo } from "./keyCombo";
import { samePress } from "./keyNotations";
import { doubleTapOf, firstStepOf, isSequence, splitSteps } from "./keySteps";

/** 2 つ続けるキーか（修飾キー 2 回は除く） */
const isKeyPair = (combo: KeyCombo): boolean => isSequence(combo) && doubleTapOf(combo) === null;

/** 2 回押すキーを、その操作に付けられない理由（付けられれば null。1 つ目のキーそのものの決まりは、呼んだ側が 1 回押しのキーとして見る） */
export function sequenceRuleOf(entry: KeyEntry, combo: KeyCombo, mac: boolean): string | null {
  const label = keyLabel(combo, mac);
  if (!isCommand(entry)) return `${label} のような 2 回押すキーは、どこでも効く操作にだけ付けられます（その場所だけで効く操作では、文字の入力とぶつかるため）`;
  if (hasDigits(entry)) return "1〜9 をまとめた操作には、2 回押すキーは付けられません";
  if (!isKeyPair(combo)) return null;
  const [first = "", second = ""] = splitSteps(combo);
  if (!splitCombo(first).mods.some((m) => m === "mod" || m === "ctrl" || m === "alt")) {
    return `${label} の 1 つ目は、⌘・⌥・⌃ のどれかと一緒に押すキーにしてください（文字を打つたびに、次のキーを待ってしまうため）`;
  }
  if (samePress(second, "Escape", mac)) return "Esc は 2 つ目を待つのをやめるキーなので、2 つ目には使えません";
  return null;
}

/** 付ける前に、ほかの決まり（断るキー・Mac とアプリのメニューのキー）で 1 回押しのキーとして見るキー（2 つ続けるキーは 1 つ目と 2 つ目。修飾キー 2 回はなし） */
export const stepsToCheck = (combo: KeyCombo): readonly KeyCombo[] => (isKeyPair(combo) ? splitSteps(combo) : isSequence(combo) ? [] : [combo]);

/**
 * 2 つ続けるキーの 1 つ目と 1 回押しのキーが同じか（どちらの向きも。1 つ目は殻が先に受けるので、その 1 回押しのキーは動かなくなる）。
 * 同じ 2 つ続けるキーどうしは、ふつうのぶつかり（samePress）で見る
 */
export function prefixClash(a: KeyCombo, b: KeyCombo, mac: boolean): boolean {
  if (isKeyPair(a) && !isSequence(b)) return samePress(firstStepOf(a), b, mac);
  if (isKeyPair(b) && !isSequence(a)) return samePress(firstStepOf(b), a, mac);
  return false;
}

/** 同じ操作のキーの中で、2 つ続けるキーの 1 つ目と 1 回押しのキーが同じなら、断る理由（1 回押しのほうが動かなくなる。なければ null） */
export function ownPrefixClashOf(keys: readonly KeyCombo[], mac: boolean): string | null {
  for (const combo of keys) {
    const single = keys.find((other) => !isSequence(other) && prefixClash(combo, other, mac) && isKeyPair(combo));
    if (single !== undefined) return `${keyLabel(single, mac)} と ${keyLabel(combo, mac)} は、1 つ目が同じなので一緒に付けられません（${keyLabel(single, mac)} が動かなくなるため）`;
  }
  return null;
}

/** 1 つ目と同じでぶつかったときの添え書き（ぶつかった相手のキー hit と、付けようとしたキー combo） */
export const prefixClashNote = (hit: KeyCombo, combo: KeyCombo, mac: boolean): string =>
  isSequence(hit)
    ? `（1 つ目が ${keyLabel(combo, mac)} と同じなので、一緒に使えません）`
    : `（${keyLabel(combo, mac)} の 1 つ目と同じキーは、一緒に使えません）`;

/** 付けたあとに出す、修飾キー 2 回の知らせ（⇧⇧ は日本語入力の切り替え・⌘⌘ と ⌃⌃ は Mac の音声入力と両方動くことがある） */
export function doubleTapCautionsOf(fresh: readonly KeyCombo[], mac: boolean): string[] {
  return fresh.flatMap((combo) => {
    const mod = doubleTapOf(combo);
    const label = keyLabel(combo, mac);
    if (mod === "shift") return [`${label} は、日本語入力の切り替えに ⇧ を使っていると、両方が動きます`];
    if (mac && (mod === "mod" || mod === "ctrl")) return [`${label} は、Mac の音声入力のショートカットに使っていると、両方が動きます`];
    return [];
  });
}
