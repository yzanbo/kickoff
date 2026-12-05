// エディタ（ファイルのエディタの Monaco・ノートと SQL の CodeMirror）の中のキーの振り分け。エディタは自分の既定のキー（⌘K に続けて押すキー・⌘L の行を選ぶなど）に
// 当たると止めるので、殻はどこでも効くキーを捕捉の段階で、エディタより先に走らせる（useCommandShortcuts）。ただし、その場所の項目（Kickoff がエディタに足したキー・
// 変えられないエディタのキー）のキーはエディタに任せ、使わなかったときだけ、どこでも効くキーを走らせる。shadowsEverywhere の項目（⌘[ ⌘] の字下げ・⌥⌘↑↓ のカーソルを足す・
// ⌘/ のコメント）のキーは、エディタが使わなかったときも、どこでも効くキーを走らせない
import { IS_MAC, type KeyInput } from "@/foundation/ui/lib/keys";
import { isCommand, matchedKeyOf, placesOf, type KeyEntry, type KeyOverrides } from "./commands";

/** エディタの要素 → その中で効く、その場所だけのキーの場所 */
const editorPlaces = new WeakMap<Element, readonly string[]>();

/** エディタの要素と、その中で効く、その場所だけのキーの場所を登録する（エディタを作ったとき。外すときは返り値を呼ぶ） */
export function registerEditorPlaces(element: Element, places: readonly string[]): () => void {
  editorPlaces.set(element, places);
  return () => {
    if (editorPlaces.get(element) === places) editorPlaces.delete(element);
  };
}

/** キーを押した所を囲むエディタの場所（入れ子のエディタは内側。エディタの外なら null） */
export function editorPlacesAt(target: EventTarget | null): readonly string[] | null {
  for (let element = target instanceof Element ? target : null; element; element = element.parentElement) {
    const places = editorPlaces.get(element);
    if (places) return places;
  }
  return null;
}

/**
 * エディタ（場所 places）の中で押したキーの持ち主: "editor" = エディタだけ（どこでも効くキーは走らせない）・"place" = その場所のキーが先（エディタが使わなければ、どこでも効くキー）・
 * null = どこでも効くキーを先に走らせる
 */
export function editorKeyTurn(e: KeyInput, places: readonly string[], list: readonly KeyEntry[], overrides: KeyOverrides, mac = IS_MAC): "editor" | "place" | null {
  let turn: "place" | null = null;
  for (const entry of list) {
    if (isCommand(entry) || !placesOf(entry).some((place) => places.includes(place)) || matchedKeyOf(e, entry, mac, overrides) === undefined) continue;
    if (entry.kind === "fixed" && entry.shadowsEverywhere) return "editor";
    turn = "place";
  }
  return turn;
}
