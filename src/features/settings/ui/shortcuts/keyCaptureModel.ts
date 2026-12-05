// キーを覚える欄の決まり（押したキーをどう扱うか）と、チップを変えたあとのキーの並び・付け替えの書き込み。部品は KeyCaptureField・ShortcutRow
import {
  comboOf,
  currentKeysOf,
  defaultKeysOf,
  digitKeys,
  keyChipsOf,
  matchKey,
  modifiersLabel,
  normalizeCombo,
  sameCombo,
  splitCombo,
  type KeyChange,
  type KeyChip,
  type KeyClash,
  type KeyCombo,
  type KeyEntry,
  type KeyOverrides,
} from "@/foundation/ui/commands";
import { IS_MAC, isComposing, isModifierKey, type KeyInput } from "@/foundation/ui/lib/keys";

/** 単独で押すと、ふつうの欄と同じ動きをするキー（Enter・Esc は閉じる、Tab・⇧Tab は次・前へ）。付けるときは「特別なキー」のメニューから選ぶ */
export const SPECIAL_KEYS: readonly KeyCombo[] = ["Enter", "Escape", "Tab", "shift+Tab"];

/** キーを覚える欄で押したキーの扱い */
export type CaptureStep =
  /** このチップの新しいキー（1〜9 をまとめて持つ項目は 9 つ） */
  | { kind: "set"; keys: readonly KeyCombo[] }
  /** 何も変えずに閉じる */
  | { kind: "close" }
  /** ふつうの欄と同じく、ピントを次・前へ（欄は閉じる） */
  | { kind: "pass" }
  /** 修飾キーだけ・日本語入力の変換中: 押している修飾キー（held）を出して続きを待つ */
  | { kind: "hold"; held: string }
  /** 1〜9 をまとめて持つ項目で、数字のないキー: 断る */
  | { kind: "needDigit" }
  /** 覚えられないキー（英数・かななど） */
  | { kind: "unknown" };

const DIGIT_CODE = /^Digit[1-9]$/;

/**
 * 押したキーの扱い。Enter・Esc・Tab・⇧Tab を単独で押したときは、ふつうの欄と同じ動き。
 * 既定のキーと同じキーを押したら、既定の書き方のまま覚える（書き方の違いで「変えた」にならないように）。
 * entry が null なら、押したキーをそのまま返す（一覧を押したキーで探すとき）
 */
export function captureStep(e: KeyInput, entry: KeyEntry | null, mac = IS_MAC): CaptureStep {
  if (isComposing(e)) return { kind: "hold", held: "" };
  const combo = comboOf(e, mac);
  if (combo === null) return isModifierKey(e) ? { kind: "hold", held: modifiersLabel(e, mac) } : { kind: "unknown" };
  if (combo === "Enter" || combo === "Escape") return { kind: "close" };
  if (combo === "Tab" || combo === "shift+Tab") return { kind: "pass" };
  if (entry === null) return { kind: "set", keys: [combo] };
  if ("digits" in entry && entry.digits) {
    // 修飾キーはそのまま、数字だけを 1〜9 に広げる（何番目かは数字のキーの位置で決める）
    return DIGIT_CODE.test(e.code ?? "") ? { kind: "set", keys: digitKeys(splitCombo(combo).mods.join("+")) } : { kind: "needDigit" };
  }
  return { kind: "set", keys: [defaultKeysOf(entry).find((d) => matchKey(e, d, mac)) ?? combo] };
}

/** 欄の中のボタン（付け替える・特別なキー・外す）で押したキーが、欄を閉じる Esc か（ボタンの Enter・Space はボタンを押す） */
export const cancelsCapture = (e: KeyInput, mac = IS_MAC): boolean => comboOf(e, mac) === "Escape";

/** 同じキーは先のものだけを残す */
const unique = (keys: readonly KeyCombo[]): KeyCombo[] => keys.filter((combo, i) => keys.findIndex((other) => normalizeCombo(other) === normalizeCombo(combo)) === i);

/** index のチップを keys に差し替えた（index が null なら後ろに足した）あとの、いまのキーの全部（同じキーは先のものだけ） */
export function withChip(chips: readonly KeyChip[], index: number | null, keys: readonly KeyCombo[]): KeyCombo[] {
  const next = index === null ? [...chips.flatMap((chip) => chip.keys), ...keys] : chips.flatMap((chip, i) => (i === index ? keys : chip.keys));
  return unique(next);
}

/** index のチップを外したあとの、いまのキーの全部 */
export const withoutChip = (chips: readonly KeyChip[], index: number): KeyCombo[] => chips.flatMap((chip, i) => (i === index ? [] : chip.keys));

/**
 * 付け替えの書き込み: ぶつかったほかの項目から、そのキーを外し（残りのキー。なければ「なし」）、entry を keys にする（null は既定に戻す）。
 * 相手の残りが既定と同じになれば、setKeysOf が変えた印を消す。overrides を省けば、いま保存している値を読む（聞いて待つ間に変わっても、その値から外す）
 */
export function reassignChanges(entry: KeyEntry, keys: readonly KeyCombo[] | null, clashes: readonly KeyClash[], overrides?: KeyOverrides): KeyChange[] {
  const removed = clashes.map(({ entry: other, keys: drop }) => ({ entry: other, keys: currentKeysOf(other, overrides).filter((combo) => !drop.some((d) => sameCombo(d, combo))) }));
  return [...removed, { entry, keys }];
}

/** 付け替えたあとの知らせ（「「サイドバーの開閉」から ⌘B を外しました」。1〜9 の項目は「⌃1〜⌃9」） */
export const reassignNotices = (clashes: readonly KeyClash[], mac = IS_MAC): string[] =>
  clashes.map(({ entry, keys }) => `「${entry.title}」から ${keyChipsOf(entry, keys, mac).map((chip) => chip.label).join("・")} を外しました`);
