// チャットのパネルのタブの列を見る通しの確かめ（pane-split・group-reorder・new-chat-place・tab-drop-clusters）が共通に使う式と操作
import { rendererModule, STORAGE_IMPORTS } from "../devtools/cdp.mjs";

/** チャットのパネル（ツールパネル・下のパネル・ノートとファイルのタブの右の欄も .board-panel なので除く） */
export const CHAT_PANEL = ".board-panel:not(.as-sidebar):not(.note-panel):not(.file-panel)";

/** ペインごとのタブの列を返す式（右の欄の入れ子のパネルは除く） */
export const TAB_BARS = `[...document.querySelectorAll("${CHAT_PANEL} [role=tablist].panel-tabs")].filter((b) => !b.closest(".agent-panel"))`;

/** 名前でタブを引く式（名前は × の名前から。一覧のペインのタブだけ。分けたペインのチャットの × は「一覧のペインに戻す」） */
export const tabNamed = (name) =>
  `[...document.querySelectorAll("${CHAT_PANEL} [role=tab]")].find((t) => t.querySelector(".panel-tab-close")?.getAttribute("aria-label") === ${JSON.stringify(`${name} のタブを閉じる`)})`;

/** チャットの画面のタブの列を、grouping でまとめる（hiddenGroups は、チップの列から隠すグループの ID） */
export const clusterTabs = (ctx, grouping, hiddenGroups = []) =>
  ctx.eval(`(async () => { ${STORAGE_IMPORTS}
    const { settings } = (await import(${JSON.stringify(rendererModule("src/features/chatPanel/ui/storage.ts"))})).storage;
    s.writeSetting(settings.tabGrouping("kanban"), ${JSON.stringify(grouping)});
    s.writeSetting(settings.hiddenGroups, ${JSON.stringify(hiddenGroups.map(String))});
    return 1; })()`);

/** 名前のタブを表示中にしているペインを「右に分ける」式（表示中のタブが、新しい右のペインへ移る） */
export const splitRight = (name) => `(${tabNamed(name)}.closest("[role=tablist]").querySelector(".panel-pane-tools button[aria-label='右に分ける']").click(), 1)`;
