// キーの登録の一覧とショートカットの土台の入口
export { commands, currentKeysOf, fixedKey, holdsKeyOf, keyItems, keyLabelsOf, localKey, matchDigitOf, matchKeyOf, paletteCommands, runCommand, subscribeKeyOverrides } from "./commands";
export type { Command, CommandContext, KeyEntry, KeyOverrides } from "./commands";
export { digitKeys, keyLabel, matchKey, splitCombo } from "./keyCombo";
export type { HeldModifiers, KeyCombo } from "./keyCombo";
export { KeyHint, useCommandKeyList, useCommandKeys, useKeyOverrides, withKey } from "./KeyHint";
export { useCommandShortcuts } from "./useCommandShortcuts";
export { commandHandler, useCommandHandler } from "./commandHandler";
