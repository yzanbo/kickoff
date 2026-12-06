// Monaco の中のモジュールのうち、エディタの専用のキーの一覧（monacoKeyList.ts）が読むものの型（Monaco は中のモジュールの型を配らないので、使う所だけを書く）。
// 名前は electron.vite.config.ts の画面のエイリアスで、node_modules のファイルへの道に直す（型はちょうど同じ名前でないと当たらない）

declare module "monaco-editor/esm/vs/platform/keybinding/common/keybindingsRegistry.js" {
  /** キーの 1 回分（keyCode は Monaco の KeyCode の数） */
  interface KeyCodeChord {
    readonly ctrlKey: boolean;
    readonly shiftKey: boolean;
    readonly altKey: boolean;
    readonly metaKey: boolean;
    readonly keyCode: number;
  }
  /** 既定のキーの 1 つ（command が "-" で始まるのは、ほかのキーを外す指定） */
  interface KeybindingItem {
    readonly keybinding: { readonly chords: readonly KeyCodeChord[] } | null;
    readonly command: string | null;
  }
  export const KeybindingsRegistry: { getDefaultKeybindings(): readonly KeybindingItem[] };
}

declare module "monaco-editor/esm/vs/editor/browser/editorExtensions.js" {
  export const EditorExtensionsRegistry: { getEditorActions(): readonly { readonly id: string; readonly label: string }[] };
}

declare module "monaco-editor/esm/vs/platform/commands/common/commands.js" {
  export const CommandsRegistry: { getCommand(id: string): { readonly metadata?: { readonly description?: string | { readonly value: string } } } | undefined };
}

declare module "monaco-editor/esm/vs/base/common/keyCodes.js" {
  export const KeyCodeUtils: { toString(keyCode: number): string };
}
