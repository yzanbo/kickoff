// キーの登録の一覧とショートカットの土台の入口
export { commands, currentKeysOf, fixedKey, keyItems, keyLabelsOf, localKey, matchIndexOf, matchKeyOf, paletteCommands, runCommand } from "./commands";
export type { Command, CommandContext, KeyEntry } from "./commands";
export { keyLabel, matchKey, splitCombo } from "./keyCombo";
export type { KeyCombo } from "./keyCombo";
export { KeyHint, useCommandKeyList, useCommandKeys, withKey } from "./KeyHint";
export { useCommandShortcuts } from "./useCommandShortcuts";
export { commandHandler, useCommandHandler } from "./commandHandler";
