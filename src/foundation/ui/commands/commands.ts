// キーの登録の一覧: ⌘K に出す操作・どこでも効くキー・その場所だけで効くキー・変えられないキーを 1 つの一覧に置く。
// 判定（殻の keydown と部品の matchKeyOf）・キーの表示・⌘K の行が同じ一覧を読む。項目は機能が ui/contributes.ts で commands.item({…}) を出す。
// どこでも効くキーの決まり: 部品が先に受けたキー（defaultPrevented）は扱わない・capture の項目はほかより先に受ける（ターミナルの中でも効く）・キーを自分で受ける部品（エディタ・ターミナル）の中は keyPlaces.ts で振り分ける。
// 利用者が変えたキーは画面の保存（storage.ts）に置き、判定と表示はどれも、いまのキー（currentKeysOf）を読む。キーの書き方と判定は keyCombo.ts
import type { ComponentType } from "react";
import { definePoint } from "@/foundation/ui/points";
import { IS_MAC, isComposing, isTextField, type KeyInput } from "@/foundation/ui/lib/keys";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { parse, routeProjectId, type Route } from "@/foundation/ui/navigation/router";
import { readSetting, subscribeSetting, writeSetting } from "@/foundation/ui/storage";
import { DIGIT_COUNT, digitModifiersOf, digitOf, holdsModifiersOf, keyLabel, matchKey, sameKeyList, typesText, type HeldModifiers, type KeyCombo } from "./keyCombo";
import { runInMainWindow, type MainCommandRequest } from "./mainWindowRequests";
import { storage } from "./storage";

export interface CommandContext {
  readonly window: "main" | "popout";
  readonly route: Route | null;
  readonly projectId: number | null;
  readonly event?: KeyboardEvent;
  /** 1〜9 をまとめて持つ項目（digits）をそのキーで走らせたとき、押した数字の何番目か（0 から） */
  readonly digit?: number;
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
  /** 1〜9 の 9 つのキーをまとめて持つ（n 番目を選ぶ。キーは digitKeys で書き、run は ctx.digit で何番目かを受ける） */
  digits?: boolean;
  /** どのウィンドウで効くか（既定 "main"） */
  windows?: "main" | "popout" | "both";
  /**
   * 別ウィンドウで押して、そのウィンドウで走らせられないとき（本体だけの項目・when が合わない・run が false）に、本体のウィンドウを前に出して
   * 本体で走らせる（探す・作る・設定など。省けば何もしない: 本体の部分の開閉・前の画面のように、見ていない本体を知らないうちに変えないもの）
   */
  fromPopout?: "main";
  /**
   * 部品が先に使った（defaultPrevented）キーでも走らせるか（既定 false）。エディタ・ターミナルの中のキーは部品より先に振り分ける（keyPlaces.ts）
   * ので、この印によらない（Monaco は使ったキーをほかへ渡さないので、この印があっても届かない）
   */
  evenIfHandled?: boolean;
  /** keydown を capture の段階で受ける（ターミナルの中でも効く ⌃` ⌘J） */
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
  /** 1〜9 の 9 つのキーをまとめて持つ（n 番目を選ぶ。キーは digitKeys で書き、部品は matchDigitOf で何番目かを読む） */
  readonly digits?: boolean;
  /** 効く場所（ショートカットの一覧のバッジ。同じ名前の場所を持つ項目どうしは、同時に効くとみなす。2 か所以上で効くキーは並べる） */
  readonly where: string | readonly string[];
  /** 効く場所の呼び名（多くの場所で効くキーを、バッジ・守りの文でまとめて呼ぶ。省けば where を並べる） */
  readonly whereLabel?: string;
  /**
   * 効く場所で文字を打たない（木・一覧・表など。同じ場所の項目はそろえる）。修飾キーのない文字・入力欄の編集のキーも付けられ、
   * そのキーはその場所の中の文字を打つ欄（名前の欄など）では合わない。省けば文字を打つ欄のある場所で、それらのキーは付けられない
   */
  readonly typing?: false;
  /** 閉じる・やめる・決めるのキー（全部は外せない。キーボードだけで抜けられなくならないよう、1 つは残す） */
  readonly required?: true;
}
/**
 * 変えられないキー: エディタ・ターミナル・Mac・アプリのメニュー・入力欄の編集・日本語入力が決めているキーと、クリックと一緒の操作
 * （一覧に見るだけで出す。Kickoff は判定しない。クリックは "mod+click" のように書く）
 */
export interface FixedKey {
  readonly kind: "fixed";
  readonly id: string;
  readonly title: string;
  readonly keys: KeyCombo | readonly KeyCombo[];
  /** 効く場所と、その呼び名（LocalKey と同じ） */
  readonly where: string | readonly string[];
  readonly whereLabel?: string;
  /** そのキーを決めているもの（「アプリのメニュー」「Mac」。キーを付けるときの断る・知らせる文に出す） */
  readonly owner?: string;
  /** どの項目にも付けられないキー（Mac が先に受けて Kickoff に届かない・取られるとアプリを終える・隠すなどができなくなる） */
  readonly reserved?: true;
  /**
   * エディタの中では、どこでも効くキーを動かさない（エディタが使わなかったときも。1 行目の ⌥⌘↑ でプロジェクトを替えない。keyPlaces.ts）。
   * 同じキーのどこでも効く操作の行に、エディタの中ではこちらになると出す
   */
  readonly shadowsEverywhere?: true;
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

/** 利用者がキーを変えられる項目か（変えられないキーのほか） */
export const isChangeable = (entry: KeyEntry): entry is Command | LocalKey => isCommand(entry) || entry.kind === "local";

/** 1〜9 の 9 つのキーをまとめて持つ項目か */
export const hasDigits = (entry: KeyEntry): boolean => "digits" in entry && entry.digits === true;

/** どこでも効くキーの効く場所の名前（アプリのメニューのキーのように、変えられないキーでもどこでも効くものは where に書く） */
export const EVERYWHERE = "どこでも";

/** 効く場所の並び（どこでも効くキー・⌘K の操作は EVERYWHERE だけ） */
export const placesOf = (entry: KeyEntry): readonly string[] => (isCommand(entry) ? [EVERYWHERE] : typeof entry.where === "string" ? [entry.where] : entry.where);

/** 効く場所の呼び名の並び（whereLabel があればそれだけ。ぶつかりは呼び名でなく placesOf で見る） */
export const placeNamesOf = (entry: KeyEntry): readonly string[] => ("whereLabel" in entry && entry.whereLabel ? [entry.whereLabel] : placesOf(entry));

/** 効く場所の呼び名（2 か所以上は「・」でつなぐ。設定の一覧のバッジ・守りの文） */
export const whereOf = (entry: KeyEntry): string => placeNamesOf(entry).join("・");

/** その項目の既定のキー（書いた順。なければ空） */
export const defaultKeysOf = (entry: KeyEntry): readonly KeyCombo[] => (entry.keys === undefined ? [] : typeof entry.keys === "string" ? [entry.keys] : entry.keys);

/** 利用者が変えたキー（項目の id → その項目のいまのキーの全部。空の並び = キーを全部外した） */
export type KeyOverrides = Readonly<Record<string, readonly KeyCombo[]>>;

/** いま保存している、利用者が変えたキー（部品は描く中で読まず、useKeyOverrides で受けて keyLabelsOf などに渡す） */
export const readKeyOverrides = (): KeyOverrides => readSetting(storage.settings.keys);

/** 利用者が変えたキーが変わったら listener を呼ぶ（ほかのウィンドウで変えたときも。やめるときは返り値を呼ぶ） */
export const subscribeKeyOverrides = (listener: () => void): (() => void) => subscribeSetting(storage.settings.keys, listener);

/**
 * その項目のいまのキー（利用者が変えていればそのキー、なければ既定。書いた順。なければ空）。変えられないキーは変えた値を見ない。
 * 1〜9 をまとめて持つ項目は、修飾キーの組ごとに 1〜9 がそろっていない値を見ない（壊れた値で n 番目がずれないように）
 */
export function currentKeysOf(entry: KeyEntry, overrides: KeyOverrides = readKeyOverrides()): readonly KeyCombo[] {
  const changed = isChangeable(entry) && Object.hasOwn(overrides, entry.id) ? overrides[entry.id] : undefined;
  if (changed === undefined || (hasDigits(entry) && digitModifiersOf(changed) === null)) return defaultKeysOf(entry);
  return changed;
}

/** 文字を打たない場所（typing: false）の、文字を打つキー（その場所の中でも、名前の欄などで打った文字には合わせない） */
const typesTextAt = (entry: KeyEntry, combo: KeyCombo): boolean => "kind" in entry && entry.kind === "local" && entry.typing === false && typesText(combo);

/** いまのキーのうち、押したもの（合わなければ undefined） */
export const matchedKeyOf = (e: KeyInput, entry: KeyEntry, mac: boolean, overrides?: KeyOverrides): KeyCombo | undefined =>
  currentKeysOf(entry, overrides).find((combo) => matchKey(e, combo, mac) && !(typesTextAt(entry, combo) && isTextField(e.target)));

/** その項目のキーを押したか（部品が自分で判定する、その場所だけで効くキー。日本語入力の変換中のキーは合わない） */
export function matchKeyOf(e: KeyInput, entry: KeyEntry, mac = IS_MAC): boolean {
  return !isComposing(e) && matchedKeyOf(e, entry, mac) !== undefined;
}

/**
 * 1〜9 をまとめて持つ項目（digits）のキーを押したなら、押した数字の何番目か（0 から。合わない・変換中は -1）。
 * 押したキーの文字でなく数字のキーの位置で決める（⌥・⇧ で出る文字が変わっても、修飾キーを変えても同じ番目で効く）
 */
export function matchDigitOf(e: KeyInput, entry: KeyEntry, mac = IS_MAC): number {
  const combo = isComposing(e) ? undefined : matchedKeyOf(e, entry, mac);
  return combo === undefined ? -1 : digitOf(combo);
}

/** その項目のいまのキーの表示（書いた順。なければ空。描く中では useKeyOverrides で受けた値を渡す） */
export const keyLabelsOf = (entry: KeyEntry, overrides?: KeyOverrides, mac = IS_MAC): string[] => currentKeysOf(entry, overrides).map((combo) => keyLabel(combo, mac));

/** 押している修飾キーが、その項目のいまのキーのどれかの修飾キーとちょうど同じか（⌘Enter で使われるボタンを、⌘ を押している間だけ光らせる） */
export const holdsKeyOf = (held: HeldModifiers, entry: KeyEntry, overrides?: KeyOverrides, mac = IS_MAC): boolean =>
  currentKeysOf(entry, overrides).some((combo) => holdsModifiersOf(held, combo, mac));

/** 項目のキーの変え方（keys はいまのキーの全部。空の並び = 全部外す。null か既定と同じ並びなら、変えた値を消して既定に戻す） */
export interface KeyChange {
  entry: KeyEntry;
  keys: readonly KeyCombo[] | null;
}

/**
 * いくつかの項目のキーを 1 回の保存で変える（付け替えで、相手から外すのと自分に付けるのを一緒に。ほかのウィンドウにも 1 回で伝わる）。
 * 変えられないキーは何もしない。ぶつかり・使えないキーは呼ぶ側が先に確かめる（keyRules の judgeKeys）
 */
export function setKeysOf(changes: readonly KeyChange[]): void {
  const next: Record<string, readonly KeyCombo[]> = { ...readKeyOverrides() };
  for (const { entry, keys } of changes) {
    if (!isChangeable(entry)) continue;
    delete next[entry.id];
    if (keys !== null && !sameKeyList(keys, defaultKeysOf(entry))) next[entry.id] = keys;
  }
  writeSetting(storage.settings.keys, next);
}

/** その項目のキーを変える（値の決まりは KeyChange） */
export const setEntryKeys = (entry: KeyEntry, keys: readonly KeyCombo[] | null): void => setKeysOf([{ entry, keys }]);

/** キーのチップ（1〜9 をまとめて持つ項目は、修飾キーの組ごとに 1 つで、9 つのキーを持つ） */
export interface KeyChip {
  label: string;
  keys: readonly KeyCombo[];
}

/** キーの並びのチップを「・」でつないだ文（「⌘K・⌘P」。1〜9 の項目は「⌃1〜⌃9」。守り・付け替えの知らせの文） */
export const keyChipsText = (entry: KeyEntry, keys: readonly KeyCombo[], mac = IS_MAC): string =>
  keyChipsOf(entry, keys, mac)
    .map((chip) => chip.label)
    .join("・");

/**
 * キーの並びのチップ（書いた順。ショートカットの一覧と、キーを付けるときの文）。1〜9 をまとめて持つ項目は 9 つずつ「⌃1〜⌃9」にまとめる
 * （9 つがそろわない並び（付け替えで当たった 1 つなど）は 1 つずつ）
 */
export function keyChipsOf(entry: KeyEntry, keys: readonly KeyCombo[], mac = IS_MAC): KeyChip[] {
  if (!hasDigits(entry) || keys.length === 0 || digitModifiersOf(keys) === null) return keys.map((combo) => ({ label: keyLabel(combo, mac), keys: [combo] }));
  const chips: KeyChip[] = [];
  for (let start = 0; start < keys.length; start += DIGIT_COUNT) {
    const group = keys.slice(start, start + DIGIT_COUNT);
    chips.push({ label: `${keyLabel(group.at(0) ?? "", mac)}〜${keyLabel(group.at(-1) ?? "", mac)}`, keys: group });
  }
  return chips;
}

/** 変えたキーを全部消して、どの項目も既定のキーに戻す */
export const resetAllKeys = (): void => writeSetting(storage.settings.keys, {});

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
 * キーの知らせに合うどこでも効くキーを、一覧の順に 1 つ走らせる（capture の段階では capture の項目だけ、ふだんの段階ではそれ以外）。
 * 走らせて run が false を返さなければ true（呼んだ側がキーを奪う）。別ウィンドウでどれも走らなければ、合った fromPopout の項目を本体に頼んで true
 * （同じキーのほかの項目がこのウィンドウで走れば、そちらが先）
 */
export function runCommandKey(
  e: KeyInput & { defaultPrevented: boolean },
  ctx: CommandContext,
  phase: "capture" | "bubble",
  list: readonly KeyEntry[] = commands.items(),
  mac = IS_MAC,
  toMain: (request: MainCommandRequest) => void = runInMainWindow,
): boolean {
  // 変えたキーは知らせ 1 つにつき 1 回だけ読む
  const overrides = readKeyOverrides();
  let forward: MainCommandRequest | undefined;
  for (const command of list) {
    if (!isCommand(command) || Boolean(command.capture) !== (phase === "capture")) continue;
    if (e.defaultPrevented && !command.evenIfHandled) continue;
    const combo = matchedKeyOf(e, command, mac, overrides);
    if (combo === undefined) continue;
    const digit = command.digits ? digitOf(combo) : undefined;
    if (allowed(command, ctx) && command.run(digit === undefined ? ctx : { ...ctx, digit }) !== false) return true;
    if (forward === undefined && ctx.window === "popout" && command.fromPopout === "main") forward = digit === undefined ? { id: command.id } : { id: command.id, digit };
  }
  if (forward === undefined) return false;
  toMain(forward);
  return true;
}

/** ⌘K に出すコマンド（group があり、いまのウィンドウで走らせてよいもの。一覧の順） */
export const paletteCommands = (): Command[] => {
  const ctx = commandContext();
  return commands.items().filter((c): c is Command => isCommand(c) && c.group !== undefined && allowed(c, ctx));
};

/** そのコマンドを走らせる（⌘K・ボタンから。走らせたら true。別ウィンドウで走らせられない fromPopout の項目は、本体に頼んで true） */
export function runCommand(id: string, ctx: Partial<CommandContext> = {}, toMain: (request: MainCommandRequest) => void = runInMainWindow): boolean {
  const command = entryOf(id);
  // 渡されていない所は、いまのウィンドウの文脈で埋める
  const { window, route, projectId } = ctx;
  const full = window !== undefined && route !== undefined && projectId !== undefined ? { ...ctx, window, route, projectId } : { ...commandContext(window), ...ctx };
  if (!command || !isCommand(command)) return false;
  if (allowed(command, full) && command.run(full) !== false) return true;
  if (full.window !== "popout" || command.fromPopout !== "main") return false;
  toMain(full.digit === undefined ? { id } : { id, digit: full.digit });
  return true;
}
