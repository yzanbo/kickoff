// キーの登録の一覧とショートカットの土台の入口
export {
  commands,
  currentKeysOf,
  defaultKeysOf,
  EVERYWHERE,
  fixedKey,
  holdsKeyOf,
  isChangeable,
  isCommand,
  keyChipsOf,
  keyItems,
  keyLabelsOf,
  localKey,
  matchDigitOf,
  matchKeyOf,
  paletteCommands,
  resetAllKeys,
  runCommand,
  setEntryKeys,
  setKeysOf,
  subscribeKeyOverrides,
  whereOf,
} from "./commands";
export type { Command, CommandContext, FixedKey, KeyChange, KeyChip, KeyEntry, KeyOverrides, LocalKey } from "./commands";
export { canLeaveKeys, judgeKeys } from "./keyRules";
export type { KeyClash, KeyVerdict } from "./keyRules";
export { comboOf, digitKeys, keyLabel, matchKey, modifiersLabel, normalizeCombo, sameCombo, splitCombo } from "./keyCombo";
export type { HeldModifiers, KeyCombo } from "./keyCombo";
export { KeyHint, useCommandKeyList, useCommandKeys, useKeyOverrides, withKey } from "./KeyHint";
export { keyCaptureProps, useCommandShortcuts } from "./useCommandShortcuts";
export { commandHandler, useCommandHandler } from "./commandHandler";
