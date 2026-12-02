// 欄（左のサイドバー・右サイドバー）の開閉のボタンのアイコンを押したときの動きの一覧（どの欄の保存も、この一覧から選ぶ。部品は panel の PaneButton）

export const PANE_BUTTON_ACTIONS = ["toggle", "window"] as const;
export type PaneButtonAction = (typeof PANE_BUTTON_ACTIONS)[number];

/** メニューの「既定の動き」の文言（toggle = 欄を開閉する / window = 欄を別ウィンドウで開く） */
export const PANE_BUTTON_ACTION_LABELS: Record<PaneButtonAction, string> = { toggle: "開閉する", window: "別ウィンドウで開く" };
