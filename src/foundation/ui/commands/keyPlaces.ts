// キーを自分で受ける部品（ファイルのエディタの Monaco・ノートと SQL の CodeMirror・ターミナル）の中のキーの振り分け。部品は自分のキー（エディタの ⌘K に続けて押すキー・
// ⌘L の行を選ぶ・ターミナルのシェルに送るキーなど）に当たると止めるので、殻はどこでも効くキーを捕捉の段階で、部品より先に走らせる（useCommandShortcuts）。
// ただし、その場所の項目（Kickoff がエディタに足したキー・変えられないエディタのキー）のキーは部品に任せ、使わなかったときだけ、どこでも効くキーを走らせる。
// shadowsEverywhere の項目（⌘[ ⌘] の字下げ・⌥⌘↑↓ のカーソルを足す・⌘/ のコメント）のキーは、部品が使わなかったときも、どこでも効くキーを走らせない
import { IS_MAC, type KeyInput } from "@/foundation/ui/lib/keys";
import { isCommand, matchedKeyOf, placesOf, shadowsEverywhereOf, type KeyEntry, type KeyOverrides } from "./commands";

interface Registration {
  places: readonly string[];
  only: ((e: KeyInput) => boolean) | undefined;
}

/** 部品の要素 → その中で効く、その場所だけのキーの場所と、振り分けるキー */
const registrations = new WeakMap<Element, Registration>();

/**
 * キーを自分で受ける部品の要素と、その中で効く、その場所だけのキーの場所を登録する（部品を作ったとき。外すときは返り値を呼ぶ）。
 * only を渡すと、合うキーだけを振り分け、ほかのキーはいままでどおり部品が先に受ける（ターミナルは isShellSpareKey）
 */
export function registerKeyPlaces(element: Element, places: readonly string[], only?: (e: KeyInput) => boolean): () => void {
  const registration = { places, only };
  registrations.set(element, registration);
  return () => {
    if (registrations.get(element) === registration) registrations.delete(element);
  };
}

/** キーを押した所を囲む部品の登録（入れ子の部品は内側。部品の外なら null） */
function registrationAt(e: KeyInput): Registration | null {
  for (let element = e.target instanceof Element ? e.target : null; element; element = element.parentElement) {
    const registration = registrations.get(element);
    if (registration) return registration;
  }
  return null;
}

/** キーを押した所を囲む部品の場所（入れ子の部品は内側。部品の外か、その部品が振り分けないキーなら null） */
export function keyPlacesAt(e: KeyInput): readonly string[] | null {
  const registration = registrationAt(e);
  return registration && (!registration.only || registration.only(e)) ? registration.places : null;
}

/** 部品が振り分けずに先に受けるキーか（ターミナルの、シェルに送るキー。どこでも効くキーと同じく、部品が使わなかったときだけ殻が見る） */
export function partTakesFirst(e: KeyInput): boolean {
  const registration = registrationAt(e);
  return registration?.only !== undefined && !registration.only(e);
}

/**
 * 部品（場所 places）の中で押したキーの持ち主: "part" = 部品だけ（どこでも効くキーは走らせない）・"place" = その場所のキーが先（部品が使わなければ、どこでも効くキー）・
 * null = どこでも効くキーを先に走らせる
 */
export function partKeyTurn(e: KeyInput, places: readonly string[], list: readonly KeyEntry[], overrides: KeyOverrides, mac = IS_MAC): "part" | "place" | null {
  let turn: "place" | null = null;
  for (const entry of list) {
    if (isCommand(entry) || !placesOf(entry).some((place) => places.includes(place)) || matchedKeyOf(e, entry, mac, overrides) === undefined) continue;
    if (shadowsEverywhereOf(entry)) return "part";
    turn = "place";
  }
  return turn;
}
