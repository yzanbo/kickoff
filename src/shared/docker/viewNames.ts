import type { SearchName } from "@shared/foundation/search/searchName";

/** ツールパネルの「Docker」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const DOCKER_VIEW_NAME = { label: "Docker", words: ["どっかー", "dokka", "dokkaa", "container", "コンテナ", "compose"] } as const satisfies SearchName;
