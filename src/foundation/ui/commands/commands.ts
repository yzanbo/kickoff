// キーの登録の一覧: ⌘K に出す操作・どこでも効くキー・その場所だけで効くキー・変えられないキーを 1 つの一覧に置く。
// 判定（殻の keydown と部品の matchKeyOf）・キーの表示・⌘K の行が同じ一覧を読む。項目は機能が ui/contributes.ts で commands.item({…}) を出す。
// どこでも効くキーの決まり: エディタが先に受けたキー（defaultPrevented）は扱わない・capture の項目はほかより先に受ける（ターミナルの中でも効く）。
// キーの書き方と判定は keyCombo.ts
import type { ComponentType } from "react";
import { definePoint } from "@/foundation/ui/points";
import { IS_MAC, isComposing, type KeyInput } from "@/foundation/ui/lib/keys";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { parse, routeProjectId, type Route } from "@/foundation/ui/navigation/router";
import { matchKey, keyLabel, type KeyCombo } from "./keyCombo";

export interface CommandContext {
  readonly window: "main" | "popout";
  readonly route: Route | null;
  readonly projectId: number | null;
  readonly event?: KeyboardEvent;
}
/** どこでも効くキーと ⌘K に出す操作（殻が window の keydown で一覧を引いて走らせる） */
export interface Command {
  id: string;
  title: string;
  /** ⌘K に出すまとまり（省けば ⌘K に出さない。何か入力したときだけ、行の右の薄い文に出す） */
  group?: string;
  /** ⌘K の行の印と、名前のほかに絞り込みに使う言葉 */
  icon?: ComponentType<{ size?: number }>;
  keywords?: string;
  /** 既定のキー（なければキーのない操作） */
  keys?: KeyCombo | readonly KeyCombo[];
  /** どのウィンドウで効くか（既定 "main"） */
  windows?: "main" | "popout" | "both";
  /** エディタ・入力欄が先に受けた（defaultPrevented）キーでも走らせるか（既定 false） */
  evenIfHandled?: boolean;
  /** keydown を capture の段で受ける（ターミナルの中でも効く ⌃` ⌘J） */
  capture?: boolean;
  when?(ctx: CommandContext): boolean;
  /** 走らせたら true（false ならキーを奪わない。⌘L で入力欄がなかったとき） */
  run(ctx: CommandContext): boolean | void | Promise<void>;
}
/**
 * その場所だけで効くキー: 部品が自分の keydown で matchKeyOf(e, 宣言) を見て動く（殻は走らせない）。
 * 宣言は部品の近くの keys.ts に置き（localKey）、機能の contributes.ts が commands.item で一覧に入れる
 */
export interface LocalKey {
  readonly kind: "local";
  readonly id: string;
  readonly title: string;
  /** 既定のキー */
  readonly keys: KeyCombo | readonly KeyCombo[];
}
/** 変えられないキー: エディタ・ターミナル・Mac・アプリのメニュー・入力欄の編集・日本語入力が決めているキー（一覧に見るだけで出す。Kickoff は判定しない） */
export interface FixedKey {
  readonly kind: "fixed";
  readonly id: string;
  readonly title: string;
  readonly keys: KeyCombo | readonly KeyCombo[];
}
/** キーの登録の一覧の項目 */
export type KeyEntry = Command | LocalKey | FixedKey;

/** キーの登録の一覧（key は id。どこでも効くキーは並びの順に判定する） */
export const commands = definePoint<KeyEntry>("commands", { key: (c) => c.id });

/** その場所だけで効くキーを宣言する */
export const localKey = (entry: Omit<LocalKey, "kind">): LocalKey => ({ kind: "local", ...entry });
/** 変えられないキーを宣言する */
export const fixedKey = (entry: Omit<FixedKey, "kind">): FixedKey => ({ kind: "fixed", ...entry });
/** 宣言のまとまり（{ 名前: 宣言 }）を、一覧に入れる項目にする（機能の contributes.ts） */
export const keyItems = (group: Readonly<Record<string, KeyEntry>>) => Object.values(group).map((entry) => commands.item(entry));

/** どこでも効くキーか ⌘K の操作か（殻が走らせる項目） */
export const isCommand = (entry: KeyEntry): entry is Command => !("kind" in entry);

/** その項目の既定のキー（書いた順。なければ空） */
export const defaultKeysOf = (entry: KeyEntry): readonly KeyCombo[] => (entry.keys === undefined ? [] : typeof entry.keys === "string" ? [entry.keys] : entry.keys);

/** その項目のいまのキー（書いた順。なければ空） */
export const currentKeysOf = (entry: KeyEntry): readonly KeyCombo[] => defaultKeysOf(entry);

/** その項目のキーを押したか（部品が自分で判定する、その場所だけで効くキー。日本語入力の変換中のキーは合わない） */
export function matchKeyOf(e: KeyInput, entry: KeyEntry, mac = IS_MAC): boolean {
  return matchIndexOf(e, entry, mac) >= 0;
}

/**
 * 押したのが、その項目のいまのキーの何番目か（合わなければ -1。日本語入力の変換中も -1）。
 * 1〜9 のように並びの n 番目を選ぶキーは、押したキーの文字でなく、この番目で選ぶ（修飾キーを変えても同じ番目で効くように）
 */
export function matchIndexOf(e: KeyInput, entry: KeyEntry, mac = IS_MAC): number {
  return isComposing(e) ? -1 : currentKeysOf(entry).findIndex((combo) => matchKey(e, combo, mac));
}

/** その項目のいまのキーの表示（書いた順。なければ空） */
export const keyLabelsOf = (entry: KeyEntry, mac = IS_MAC): string[] => currentKeysOf(entry).map((combo) => keyLabel(combo, mac));

/** id の項目（なければ undefined） */
export const entryOf = (id: string): KeyEntry | undefined => commands.items().find((c) => c.id === id);

/** そのウィンドウで、いま走らせてよいか */
function allowed(command: Command, ctx: CommandContext): boolean {
  const windows = command.windows ?? "main";
  return (windows === "both" || windows === ctx.window) && (command.when?.(ctx) ?? true);
}

/** いまのウィンドウの文脈（メインのウィンドウはいまの画面とそのプロジェクト） */
export function commandContext(window: "main" | "popout" = isPopoutWindow() ? "popout" : "main", event?: KeyboardEvent): CommandContext {
  const route = window === "main" ? parse(location.hash) : null;
  return { window, route, projectId: route ? routeProjectId(route) : null, ...(event ? { event } : {}) };
}

/**
 * キーの知らせに合うどこでも効くキーを、一覧の順に 1 つ走らせる（capture の段は capture の項目だけ、ふだんの段はそれ以外）。
 * 走らせて run が false を返さなければ true（呼んだ側がキーを奪う）
 */
export function runCommandKey(e: KeyInput & { defaultPrevented: boolean }, ctx: CommandContext, phase: "capture" | "bubble", list: readonly KeyEntry[] = commands.items(), mac = IS_MAC): boolean {
  for (const command of list) {
    if (!isCommand(command) || Boolean(command.capture) !== (phase === "capture")) continue;
    if (e.defaultPrevented && !command.evenIfHandled) continue;
    if (!currentKeysOf(command).some((combo) => matchKey(e, combo, mac)) || !allowed(command, ctx)) continue;
    if (command.run(ctx) !== false) return true;
  }
  return false;
}

/** ⌘K に出すコマンド（group があり、いまのウィンドウで走らせてよいもの。一覧の順） */
export const paletteCommands = (): Command[] => {
  const ctx = commandContext();
  return commands.items().filter((c): c is Command => isCommand(c) && c.group !== undefined && allowed(c, ctx));
};

/** そのコマンドを走らせる（⌘K・ボタンから。走らせたら true） */
export function runCommand(id: string, ctx: Partial<CommandContext> = {}): boolean {
  const command = entryOf(id);
  // 渡されていない所は、いまのウィンドウの文脈で埋める
  const { window, route, projectId } = ctx;
  const full = window !== undefined && route !== undefined && projectId !== undefined ? { ...ctx, window, route, projectId } : { ...commandContext(window), ...ctx };
  if (!command || !isCommand(command) || !allowed(command, full)) return false;
  return command.run(full) !== false;
}
