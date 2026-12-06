// 修飾キーと、押しても文字にも操作にもならないキー（ロックのキーなど）の KeyboardEvent の key。
// 画面（キーを覚える欄・2 つ目を待つ間）とメイン（入れ子の文書で 2 つ目を待つ間）が同じ並びで見分ける

const MODIFIER_KEYS = new Set(["Shift", "Meta", "Control", "Alt", "AltGraph", "CapsLock", "Fn", "FnLock", "OS", "Hyper", "Super", "Symbol", "SymbolLock", "NumLock", "ScrollLock"]);

/** 修飾キーだけのキーか（key は KeyboardEvent の key。Electron の before-input-event の input.key も同じ名前） */
export const isModifierKeyName = (key: string): boolean => MODIFIER_KEYS.has(key);
