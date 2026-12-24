import { useSyncExternalStore } from "react";
import { readSetting, storedIds, subscribeFamily, writeSetting, type SettingFamily } from "@/foundation/ui/storage";
import { foldRule, isFoldOpen, type FoldRule } from "./foldRule";
import { storage as uiStorage } from "./storage";
import { useSetting } from "./useSetting";
import { useWindowEvent } from "./useWindowEvent";

// まとまりの開閉の覚え方（1 つだけ）。サイドバー・ボード・パネルのタブのまとまりで共通に、hooks/storage.ts の fold（ui:fold）に
// 「<場所>:<まとまりのキー>」で "1"（開いている）/ "0"（閉じている）を覚える。覚えていなければ、まとまりごとの初めの値（defaultOpen）。
// 場所は "sidebar"（サイドバー。「すべて閉じる / 開く」が効く）・"sidebarGroups"（サイドバーのプロジェクトのグループの見出し）・"board:<ボード>"（ボードのレーン・列のアーカイブ済み）・"panel"（タブのまとまり。すべてのパネルで共通）・"composer"（入力欄の上のサブエージェント・子チャットの一覧のアーカイブ済み・ノートの一覧の欄など。すべてのチャットで共通）

const FOLD_ALL_EVENT = "kickoff:fold-all";

const foldId = (place: string, key: string) => `${place}:${key}`;

interface FoldOptions {
  /** 覚えていないときに開いているか（初めは開く。アーカイブ済みは閉じる） */
  defaultOpen?: boolean;
  /** 覚えた値に関係なく開いて見せる（検索・絞り込みの間） */
  forceOpen?: boolean;
}

/** 「すべて閉じる / 開く」を受け取る（その場所のものだけ。collapsed: 閉じるなら true） */
function useFoldAll(place: string, handler: (collapsed: boolean) => void) {
  useWindowEvent(FOLD_ALL_EVENT, (e) => {
    const { detail } = e as CustomEvent<{ place: string; collapsed: boolean }>;
    if (detail.place === place) handler(detail.collapsed);
  });
}

/**
 * まとまり 1 つの開閉（place: 場所、key: まとまりのキー）。その場所の「すべて閉じる / 開く」にも従う。
 * toggle は見えている開閉を逆にする（forceOpen で開いて見せている間に押すと、絞り込みをやめたときに閉じている）
 */
export function useFold(place: string, key: string, { defaultOpen = true, forceOpen = false }: FoldOptions = {}) {
  const [stored, setStored] = useSetting(uiStorage.settings.fold(foldId(place, key)));
  const open = isFoldOpen(foldRule(key, defaultOpen), stored ?? null, forceOpen);
  useFoldAll(place, (collapsed) => setStored(!collapsed));
  return { open, set: setStored, toggle: () => setStored(!open) };
}

const subscribeFolds = (listener: () => void) => subscribeFamily(uiStorage.settings.fold as SettingFamily<unknown>, listener);
const read = (place: string, key: string) => readSetting(uiStorage.settings.fold(foldId(place, key)));

/**
 * 覚えた開閉を読む（覚えていなければ null）。キーを押したときに並びを作る関数へ、読み手として渡す（購読しない。
 * 描く部品は useFold・useFolds で購読して読み、どちらも開いているかは foldRule.ts の isFoldOpen で決める）
 */
export const readFold = (place: string, key: string): boolean | null => read(place, key) ?? null;

/**
 * 同じ場所のいくつものまとまりの開閉（一覧の中で 1 つずつ hook を呼べないとき）。keys はこの部品で読むまとまりのキーで、
 * そのどれかが変わったときだけ描き直す（ほかの場所の開閉では描き直さない）。その場所の「すべて閉じる / 開く」では keys をそろえる
 * （描いていないまとまりのキーも渡してよい）。set は参照が変わらない（memo した部品に渡せる）
 */
export function useFolds(place: string, keys: readonly string[]) {
  const snapshot = useSyncExternalStore(subscribeFolds, () => JSON.stringify(keys.map((key) => [key, read(place, key)])));
  // 描画で読む値を購読した snapshot から作る。保存先を直接読むだけでは、React Compiler が isOpen と描画を使い回してしまう。
  const values = new Map<string, boolean | null>(JSON.parse(snapshot));
  const set = (key: string, open: boolean) => writeSetting(uiStorage.settings.fold(foldId(place, key)), open);
  const isOpen = (key: string, defaultOpen = true) => isFoldOpen(foldRule(key, defaultOpen), values.get(key) ?? null);
  /** 決まり（foldRule.ts）で開いているか（fold のキーは keys に入れたものを読む） */
  const openOf = (rule: FoldRule, forceOpen = false) => isFoldOpen(rule, rule.kind === "fold" ? (values.get(rule.key) ?? null) : null, forceOpen);
  useFoldAll(place, (collapsed) => keys.forEach((key) => set(key, !collapsed)));
  return { isOpen, openOf, set, toggle: (key: string, defaultOpen = true) => set(key, !isOpen(key, defaultOpen)) };
}

/** まとまり 1 つの開閉を部品の外から変える（開くものを見せる前に、その入ったまとまりを開く。描いている useFold は保存の知らせでそろう） */
export const setFold = (place: string, key: string, open: boolean) => writeSetting(uiStorage.settings.fold(foldId(place, key)), open);

/**
 * その場所で覚えている開閉のキーを付け替える（キーに入れた名前が変わったとき）。map はキーを受けて、新しいキー・同じキー（変えない）・null（覚えを消す）を返す。
 * 先にすべて読んで前のキーを消してから書く（付け替えの前と後のキーが重なっても、書いたばかりのものを消さないように）
 */
export function remapFolds(place: string, map: (key: string) => string | null): void {
  const prefix = `${place}:`;
  const changes = storedIds(uiStorage.settings.fold).flatMap((id) => {
    if (!id.startsWith(prefix)) return [];
    const key = id.slice(prefix.length);
    const next = map(key);
    return next === key ? [] : [{ key, next, open: read(place, key) }];
  });
  for (const { key } of changes) writeSetting(uiStorage.settings.fold(foldId(place, key)), undefined);
  for (const { next, open } of changes) if (next !== null) writeSetting(uiStorage.settings.fold(foldId(place, next)), open);
}

/**
 * 場所の「すべて閉じる / 開く」（サイドバーの見出しの行）: その場所で覚えているまとまり（描いていないもの・閉じたプロジェクトの中も）をそろえ、
 * 描いているまとまり（useFold・useFolds の keys）にも知らせる
 */
export function foldAll(place: string, collapsed: boolean) {
  const prefix = `${place}:`;
  for (const id of storedIds(uiStorage.settings.fold)) if (id.startsWith(prefix)) writeSetting(uiStorage.settings.fold(id), !collapsed);
  window.dispatchEvent(new CustomEvent(FOLD_ALL_EVENT, { detail: { place, collapsed } }));
}
