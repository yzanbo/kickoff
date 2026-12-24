// チャットのパネルのタブの列を見る通しの確かめ（pane-split・group-reorder・new-chat-place）が共通に使う式。どれも画面の中で流す

/** チャットのパネル（ツールパネル・下のパネル・ノートとファイルのタブの右の欄も .board-panel なので除く） */
export const CHAT_PANEL = ".board-panel:not(.as-sidebar):not(.note-panel):not(.file-panel)";

/** ペインごとのタブの列を返す式（右の欄の入れ子のパネルは除く） */
export const TAB_BARS = `[...document.querySelectorAll("${CHAT_PANEL} [role=tablist].panel-tabs")].filter((b) => !b.closest(".agent-panel"))`;

/** 名前でタブを引く式（名前は × の名前から。一覧のペインのタブだけ。分けたペインのチャットの × は「一覧のペインに戻す」） */
export const tabNamed = (name) =>
  `[...document.querySelectorAll("${CHAT_PANEL} [role=tab]")].find((t) => t.querySelector(".panel-tab-close")?.getAttribute("aria-label") === ${JSON.stringify(`${name} のタブを閉じる`)})`;

/** 名前のタブを表示中にしているペインを「右に分ける」式（表示中のタブが、新しい右のペインへ移る） */
export const splitRight = (name) => `(${tabNamed(name)}.closest("[role=tablist]").querySelector(".panel-pane-tools button[aria-label='右に分ける']").click(), 1)`;
