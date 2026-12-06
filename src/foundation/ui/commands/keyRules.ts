// キーを付ける前の守り（設定の「ショートカット」の節が、キーを付ける・既定に戻す前に呼ぶ）。
// 断るキー: Mac・アプリのメニューが取るキー（reserved）・どこでも効く操作の修飾キーのないキー・文字を打つ所の文字と入力欄の編集・日本語入力のキー。
// ぶつかり方は効く場所で分ける: 同じ場所（どちらも「どこでも」も。使えるとき when の違いは見ない）は、付け替える（相手から外す）かを聞く。
// 「どこでも」とその場所だけなら、その場所ではその場所のキーが先に動くと知らせる（ほかより先に受けるどこでも効くキーとは一緒に使えないので聞く）。
// 場所が分かれるなら、そのまま付ける。項目の既定のキーは断る決まりと知らせに当てない（Kickoff が選んだキー。ぶつかりは見る）。
// 2 回押すキーの決まりは sequenceRules.ts（2 つ続けるキーの 1 つ目は、どこでも効く 1 回押しのキーと同じ決まりでも見る）
import { FUNCTION_KEY, IS_MAC, type KeyInput } from "@/foundation/ui/lib/keys";
import {
  currentKeysOf,
  defaultKeysOf,
  EVERYWHERE,
  hasDigits,
  isChangeable,
  isCommand,
  keyChipsText,
  placeNamesOf,
  placesOf,
  shadowsEverywhereOf,
  typesNothing,
  whereOf,
  type Command,
  type KeyEntry,
  type KeyOverrides,
  type LocalKey,
} from "./commands";
import { digitKeys, keyLabel, matchKey, splitCombo, typesText, type KeyCombo } from "./keyCombo";
import { samePress } from "./keyNotations";
import { isSequence, splitSteps } from "./keySteps";
import { doubleTapCautionsOf, ownPrefixClashOf, prefixClash, prefixClashNote, sequenceRuleOf, stepsToCheck } from "./sequenceRules";

/** 付け替えるときに外す、ほかの項目のキー（1〜9 の項目は修飾キーの組ごとの 9 つ） */
export interface KeyClash {
  entry: Command | LocalKey;
  keys: readonly KeyCombo[];
  /** 「⌘B は「サイドバーの開閉」で使っています」 */
  message: string;
}

/** キーを付ける前の答え（notes は付けたあとに出す知らせ） */
export type KeyVerdict =
  | { kind: "refuse"; reason: string }
  /** 同じ場所のほかの項目が使っている: 付け替える（相手から外して付ける）か聞く */
  | { kind: "clash"; clashes: readonly KeyClash[]; notes: readonly string[] }
  | { kind: "ok"; notes: readonly string[] };

const ARROWS_AND_DELETE = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Backspace", "Delete"];
/**
 * 入力欄の文字の編集のキー（Mac の入力欄の決まり）: ⌃ のカーソルの移動・削除、⌘ / ⌥ ＋矢印・⌫ の移動と削除（⇧ 付きは選びながら）、
 * 修飾キーのない ⌫・⌦、取り消す・切り取る・コピー・ペースト・すべてを選ぶ
 */
const TEXT_EDITING_KEYS: readonly KeyCombo[] = [
  ...[..."aefbnpdhkytovl"].map((k) => `ctrl+${k}`),
  ...ARROWS_AND_DELETE.flatMap((k) => [`mod+${k}`, `shift+mod+${k}`, `alt+${k}`, `alt+shift+${k}`]),
  ...["Backspace", "Delete"].flatMap((k) => [k, `shift+${k}`]),
  ...["mod+z", "shift+mod+z", "mod+x", "mod+c", "mod+v", "alt+shift+mod+code:KeyV", "mod+a"],
];
/** 日本語入力のキー（ひらがな・カタカナ・英数などに変える） */
const IME_KEYS: readonly KeyCombo[] = ["ctrl+j", "ctrl+k", "ctrl+l", "ctrl+;", "ctrl+:", "ctrl+shift+j", "ctrl+shift+k", "ctrl+shift+l"];
/** Mac のサービスのキー（文を選んでいるときに、Kickoff が受けなければサービスが動く） */
const SERVICE_KEYS: readonly KeyCombo[] = ["shift+mod+a", "shift+mod+l", "shift+mod+m", "shift+mod+y"];
/**
 * シェルがほとんど使わない ⌃ のキー（⌃Tab はシェルでは Tab と区別されず、⌃1〜⌃9 はまず使わない）。ターミナルの中でも、どこでも効くキーに付いていれば
 * Kickoff が先に受ける（⌃3〜⌃8 の制御文字はシェルに送れなくなる）。ほかの ⌘ のないキーはシェルに送るので、どこでも効く操作に付けたときに知らせる
 */
const SHELL_SPARE_KEYS: readonly KeyCombo[] = ["ctrl+Tab", "ctrl+shift+Tab", ...digitKeys("ctrl")];
/** 一覧に場所を並べる数（多ければ「ほか n か所」） */
const PLACES_SHOWN = 3;

/** 同じ押し方のキーが list にあるか（押したキーの書き方と宣言の書き方が違っても同じキーとして見る） */
const inList = (list: readonly KeyCombo[], combo: KeyCombo, mac: boolean): boolean => list.some((other) => samePress(other, combo, mac));
const modsOf = (combo: KeyCombo): string[] => splitCombo(combo).mods;
/** その場所のキーに譲らないどこでも効く項目（capture は先に受けて止める・evenIfHandled は使われても走る）: その場所のキーと同じキーにすると、片方しか動かないか両方動く */
const firstEverywhere = (entry: KeyEntry): boolean => isCommand(entry) && Boolean(entry.capture || entry.evenIfHandled);
/** 効くウィンドウ（別ウィンドウから本体に頼む項目は、別ウィンドウで押しても動く） */
const windowsOf = (command: Command) => (command.fromPopout === "main" ? "both" : (command.windows ?? "main"));

/** 押したキーが、シェルがほとんど使わない ⌃ のキーか（ターミナルが registerKeyPlaces の only に渡す） */
export const isShellSpareKey = (e: KeyInput, mac = IS_MAC): boolean => SHELL_SPARE_KEYS.some((combo) => matchKey(e, combo, mac));

/** 閉じる・やめる・決めるのキー（全部は外せない） */
export const isRequired = (entry: KeyEntry): boolean => "kind" in entry && entry.kind === "local" && entry.required === true;

/** そのキーを使っているものの呼び名（「アプリのメニューの「コピー」」「Mac の「画面を撮る」」「「サイドバーの開閉」」。英字の名前のあとは空白） */
function whoOf(entry: KeyEntry): string {
  const owner = "owner" in entry ? entry.owner : undefined;
  return `${owner ? `${owner}${/[A-Za-z0-9]$/.test(owner) ? " " : ""}の` : ""}「${entry.title}」`;
}

/** 仮名・漢字のあとに続ける語（英字で始まれば空白を挟む: 「⌘Space は Mac の…」） */
const spaced = (text: string): string => (/^[A-Za-z0-9]/.test(text) ? ` ${text}` : text);

/** そのキーを付けられない理由（付けられれば null）。reserved のほかは、項目の既定のキーには当てない */
function ruleOf(entry: Command | LocalKey, combo: KeyCombo, mac: boolean): string | null {
  if (isSequence(combo)) {
    const first = stepsToCheck(combo).at(0);
    return sequenceRuleOf(entry, combo, mac) ?? (first === undefined ? null : ruleOf(entry, first, mac));
  }
  const label = keyLabel(combo, mac);
  const { key } = splitCombo(combo);
  const plain = modsOf(combo).every((m) => m === "shift");
  if (isCommand(entry) && plain && !FUNCTION_KEY.test(key)) return `${label} のように ⌘・⌃・⌥ のないキーは、どこでも効く操作には付けられません（欄や一覧で使うキーのため）`;
  // 文字を打つ欄のない場所（typing: false）には、文字・入力欄の編集・日本語入力のキーも付けられる
  if (typesNothing(entry)) return null;
  if (typesText(combo)) return `${label} は文字の入力になるので、文字を打つ所で効く操作には付けられません（⌘ か ⌃ と一緒に押してください）`;
  if (inList(TEXT_EDITING_KEYS, combo, mac)) return `${label} は入力欄の文字の編集に使うので、文字を打つ所で効く操作には付けられません`;
  if (inList(IME_KEYS, combo, mac)) return `${label} は日本語入力に使うので、文字を打つ所で効く操作には付けられません`;
  return null;
}

/** ⌃1〜⌃9（⌃ だけと数字）のキー: Mac の「デスクトップ n へ切り替え」をオンにした人には届かない */
const isDesktopKey = (combo: KeyCombo): boolean => {
  const { mods, key } = splitCombo(combo);
  return mods.length === 1 && mods.at(0) === "ctrl" && /^(code:Digit)?[1-9]$/.test(key);
};

/** 付けたあとに出す、届かないことがあるキーの知らせ（項目の既定のキーには出さない） */
function cautionsOf(entry: Command | LocalKey, freshKeys: readonly KeyCombo[], mac: boolean): string[] {
  const notes: string[] = doubleTapCautionsOf(freshKeys, mac);
  // 2 つ続けるキーは 1 つ目と 2 つ目を 1 回押しのキーとして見る（ターミナルに送るかは 1 つ目だけで決まる）
  const fresh = freshKeys.flatMap(stepsToCheck);
  const firsts = freshKeys.flatMap((combo) => stepsToCheck(combo).slice(0, 1));
  const desktop = fresh.filter(isDesktopKey);
  if (desktop.length > 0) {
    const n = desktop.length > 1 ? "1〜9" : (/[1-9]$/.exec(desktop.at(0) ?? "")?.at(0) ?? "");
    notes.push(`${keyChipsText(entry, desktop, mac)} は、Mac の設定で「デスクトップ ${n} へ切り替え」をオンにしていると届きません`);
  }
  for (const combo of fresh.filter((c) => inList(SERVICE_KEYS, c, mac))) notes.push(`${keyLabel(combo, mac)} は Mac のサービスにも使われていて、この操作が動かない所で文を選んで押すと、サービスが動きます`);
  if (isCommand(entry) && !entry.capture && firsts.some((combo) => !modsOf(combo).includes("mod") && !inList(SHELL_SPARE_KEYS, combo, mac))) {
    notes.push("⌘ のないキーは、ターミナルの中ではターミナルに送るので効きません");
  }
  // 数字・Space の位置はどの配列でも同じなので、英字・記号のキーの位置だけ
  const byPosition = fresh.filter((combo) => /^code:(?!Digit|Space)/.test(splitCombo(combo).key));
  for (const combo of byPosition) notes.push(`${keyLabel(combo, mac)} はキーの位置で覚えます（キー配列を変えると、同じ位置にある別のキーで動きます）`);
  return notes;
}

/** 2 つの項目のぶつかり方（clash = 片方しか動かない・localFirst = その場所ではその場所のキーが先・apart = 場所が分かれる） */
function relationOf(a: KeyEntry, b: KeyEntry): "clash" | "localFirst" | "apart" {
  const aEverywhere = everywhere(a);
  const bEverywhere = everywhere(b);
  if (aEverywhere && bEverywhere) {
    // どちらも「どこでも」の操作でも、効くウィンドウが分かれていれば（本体だけ・別ウィンドウだけ）同時には動かない
    if (isCommand(a) && isCommand(b)) return windowsOf(a) === "both" || windowsOf(b) === "both" || windowsOf(a) === windowsOf(b) ? "clash" : "apart";
    return "clash";
  }
  if (aEverywhere || bEverywhere) return firstEverywhere(a) || firstEverywhere(b) ? "clash" : "localFirst";
  // その場所だけのキーどうしは、効く場所が 1 つでも重なればぶつかる（2 か所で効くキーは、どちらの場所の項目ともぶつかる）
  return placesOf(a).some((place) => placesOf(b).includes(place)) ? "clash" : "apart";
}

/** どこでも効く項目か（変えられないキーでも、アプリのメニューのように where が EVERYWHERE のもの） */
const everywhere = (entry: KeyEntry): boolean => placesOf(entry).includes(EVERYWHERE);

/** 付け替えるときに相手から外すキー（1〜9 の項目は、当たったキーの修飾キーの組の 9 つをまとめて） */
function removedKeysOf(other: KeyEntry, hit: readonly KeyCombo[], overrides: KeyOverrides): readonly KeyCombo[] {
  if (!hasDigits(other)) return hit;
  const groups = new Set(hit.map((combo) => modsOf(combo).join("+")));
  return currentKeysOf(other, overrides).filter((combo) => groups.has(modsOf(combo).join("+")));
}

/** 場所の並びの文（多ければ「ほか n か所」） */
const placesText = (places: readonly string[]): string =>
  places.length > PLACES_SHOWN ? `${places.slice(0, PLACES_SHOWN).join("・")} ほか ${places.length - PLACES_SHOWN} か所` : places.join("・");

/**
 * entry に keys（新しく付けるキー。1〜9 の項目は修飾キーの組の 9 つ）を付けてよいか。entries はキーの登録の一覧の全部、overrides は利用者が変えたキー。
 * 断るときは理由・同じ場所のほかの項目が使っていれば外すキー・付けられれば知らせを返す
 */
export function judgeKeys(entry: Command | LocalKey, keys: readonly KeyCombo[], entries: readonly KeyEntry[], overrides: KeyOverrides, mac = IS_MAC): KeyVerdict {
  const own = defaultKeysOf(entry);
  const fresh = keys.filter((combo) => !inList(own, combo, mac));
  const others = entries.filter((other) => other.id !== entry.id);
  for (const combo of keys.flatMap((k) => [k, ...(isSequence(k) ? splitSteps(k) : [])])) {
    const holder = others.find((other) => "reserved" in other && other.reserved && currentKeysOf(other, overrides).some((k) => samePress(k, combo, mac)));
    if (holder) return { kind: "refuse", reason: `${keyLabel(combo, mac)} は${spaced(whoOf(holder))}で使うので、付けられません` };
  }
  for (const combo of fresh) {
    const reason = ruleOf(entry, combo, mac);
    if (reason) return { kind: "refuse", reason };
  }
  const ownClash = ownPrefixClashOf(keys, mac);
  if (ownClash) return { kind: "refuse", reason: ownClash };

  const clashes: KeyClash[] = [];
  // その場所のキーが先に動く所（entry が「どこでも」のとき）と、entry が代わりに動く「どこでも」の操作（entry がその場所だけのとき）
  const localsFirst: KeyEntry[] = [];
  const replaced: KeyEntry[] = [];
  for (const other of others) {
    const otherKeys = currentKeysOf(other, overrides);
    // 2 つ続けるキーの 1 つ目と同じ 1 回押しのキーは、場所に関わらずぶつかる（1 つ目は殻がほかより先に受けるため）
    const prefixHit = otherKeys.filter((k) => !inList(keys, k, mac) && keys.some((combo) => prefixClash(combo, k, mac)));
    const hit = [...otherKeys.filter((k) => inList(keys, k, mac)), ...prefixHit];
    if (hit.length === 0) continue;
    const relation = prefixHit.length > 0 ? "clash" : relationOf(entry, other);
    if (relation === "apart") continue;
    const hitText = keyChipsText(other, hit, mac);
    if (relation === "clash") {
      if (!isChangeable(other)) return { kind: "refuse", reason: `${hitText} は${spaced(whoOf(other))}で使っていて、変えられません` };
      const removed = removedKeysOf(other, hit, overrides);
      if (isRequired(other) && otherKeys.every((k) => inList(removed, k, mac)))
        return { kind: "refuse", reason: `${hitText} は「${other.title}」の最後のキーなので、外せません（閉じる・やめる・決めるのキーは 1 つ残します）` };
      const prefix = prefixHit.at(0);
      const prefixOf = prefix === undefined ? undefined : keys.find((combo) => prefixClash(combo, prefix, mac));
      const first = prefix === undefined && everywhere(entry) !== everywhere(other) ? "（どこでも、その場所のキーより先に受ける操作）" : "";
      const why = prefix !== undefined && prefixOf !== undefined ? prefixClashNote(prefix, prefixOf, mac) : "";
      const whole = removed.length > hit.length ? `。付け替えると ${keyChipsText(other, removed, mac)} をまとめて外します` : "";
      clashes.push({ entry: other, keys: removed, message: `${hitText} は「${other.title}」${first}で使っています${why}${whole}` });
    } else if (!shadowsEverywhereOf(other) && hit.some((k) => !(inList(own, k, mac) && inList(defaultKeysOf(other), k, mac)))) {
      // 両方とも既定のキーどうし（Kickoff が決めた重なり）は知らせない。エディタだけが受けるキーは、一覧の行にいつも出す（shadowNotesOf）
      (everywhere(entry) ? localsFirst : replaced).push(other);
    }
  }

  const notes: string[] = [];
  const first = localsFirst.at(0);
  if (first) {
    const places = [...new Set(localsFirst.flatMap(placeNamesOf))];
    notes.push(`${keyChipsText(entry, keys, mac)} は、${placesText(places)}では、その場所の「${first.title}」${localsFirst.length > 1 ? "など" : ""}が先に動きます`);
  }
  if (replaced.length > 0) notes.push(`${whereOf(entry)}では、${replaced.map(whoOf).join("・")}の代わりにこちらが動きます`);
  notes.push(...cautionsOf(entry, fresh, mac));
  return clashes.length > 0 ? { kind: "clash", clashes, notes } : { kind: "ok", notes };
}

/** どこでも効く項目のいまのキーのうち、ある場所ではその場所の項目だけが動くキーの知らせ（エディタの中の ⌘[ は字下げ。一覧の行にいつも出す） */
export function shadowNotesOf(entry: KeyEntry, entries: readonly KeyEntry[], overrides: KeyOverrides, mac = IS_MAC): string[] {
  if (!isCommand(entry)) return [];
  const keys = currentKeysOf(entry, overrides);
  return entries.flatMap((other) => {
    const hit = shadowsEverywhereOf(other) ? currentKeysOf(other, overrides).filter((k) => inList(keys, k, mac)) : [];
    return hit.length > 0 ? [`${keyChipsText(entry, hit, mac)} は、${placesText(placeNamesOf(other))}では「${other.title}」になります`] : [];
  });
}

/** keys を外したあとのキーで足りるか（閉じる・やめる・決めるのキーは、全部は外せない） */
export const canLeaveKeys = (entry: KeyEntry, keysAfter: readonly KeyCombo[]): boolean => !isRequired(entry) || keysAfter.length > 0;
