// 右上の右サイドバーのボタン（RightSidebarButton）を押したときの動きの一覧（保存は storage の sideButtonAction）

export const SIDE_BUTTON_ACTIONS = ["toggle", "window"] as const;
export type SideButtonAction = (typeof SIDE_BUTTON_ACTIONS)[number];

/** メニューの「既定の動き」の文言（toggle = 右サイドバーを開閉する / window = 右サイドバーを別ウィンドウで開く） */
export const SIDE_BUTTON_ACTION_LABELS: Record<SideButtonAction, string> = { toggle: "開閉する", window: "別ウィンドウで開く" };
