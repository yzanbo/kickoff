// キーの登録の一覧とショートカットの土台の入口
export {
  commands,
  currentKeysOf,
  defaultKeysOf,
  EVERYWHERE,
  fixedKey,
  hasDigits,
  holdsKeyOf,
  isChangeable,
  isCommand,
  keyChipsOf,
  keyChipsText,
  keyItems,
  keyLabelsOf,
  localKey,
  matchDigitOf,
  matchKeyOf,
  readKeyOverrides,
  resetAllKeys,
  setEntryKeys,
  setKeysOf,
  subscribeKeyOverrides,
  placesOf,
  whereOf,
} from "./commands";
export { commandContext, paletteCommands, runCommand, runRequested } from "./runCommands";
export type { Command, CommandContext, FixedKey, KeyChange, KeyChip, KeyEntry, KeyOverrides, LocalKey, PaletteTarget } from "./commands";
export { canLeaveKeys, isShellSpareKey, judgeKeys, shadowNotesOf } from "./keyRules";
export { ownPrefixClashOf } from "./sequenceRules";
export type { KeyClash, KeyVerdict } from "./keyRules";
export { comboOf, digitGroupsOf, digitKeys, isKeyCombo, isKeyList, keyLabel, matchKey, modifiersLabel, sameCombo, sameKeyList, splitCombo } from "./keyCombo";
export { ariaKeysOf, codeOfKey, keyInputOf, menuAcceleratorOf } from "./keyNotations";
export { doubleTap, firstStepOf, isSequence, keySequence } from "./keySteps";
export { pendingStep, runDoubleTap, runSequenceKey, sequenceKeysOf, stopWaiting } from "./keySequences";
export type { HeldModifiers, KeyCombo } from "./keyCombo";
export { KeyHint, keyHints, useCommandKeyList, useCommandKeyProps, useCommandKeys, useCommandShortcut, useKeyOverrides, withKey } from "./KeyHint";
export type { CommandTarget } from "./KeyHint";
export { keyCaptureProps, useCommandShortcuts } from "./useCommandShortcuts";
export { registerKeyPlaces } from "./keyPlaces";
export { commandHandler, useCommandHandler } from "./commandHandler";
export { devtoolsOfFocused, REFRESH_COMMAND_ID, refreshFocused } from "./focusedActions";
