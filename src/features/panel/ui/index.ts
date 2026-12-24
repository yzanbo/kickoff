// panel の画面の API（ほかの機能から読むもの）
import { storage } from "./storage";

export type { PanelTab, TerminalTarget } from "./panelTypes";
export type { PanelState } from "./state/panelState";
export { focusedTabOf } from "./state/panelState";
export type { PaneLayout, PaneLeaf, PaneNode, SplitDir } from "./layout/paneTree";
export { activeTabOf, focusedPane, homePane, isTabVisible, leavesOf, paneOfTab, singlePane } from "./layout/paneTree";
export type { InsertSlot } from "./layout/paneGeometry";
export { reconcileLayout } from "./layout/paneLayout";
export { forwardPanelOp } from "./state/panelMirror";
export type { DraftScope, PanelScope, PanelSurface, SavedTabs, StripProps, SurfaceExt, TabLook, TabPlace, ViewScope, WindowScope } from "./surface";
export { usePanel, type PanelController } from "./usePanel";
export { PopOutTabButton } from "./tabs/PopOutTabButton";
export { BrowserAdds, TerminalAdds } from "./openWith/OpenWithAdds";
export { Panel } from "./Panel";
export { MaximizeButton, type PanelFrame } from "./PanelTools";
export { unmaximizePanels } from "./panelMaximize";
export type { TabGroupBadge, TabGroupLookup } from "./kind";
export { useTabPage } from "./tabs/tabPageContext";
export { closeTabsWhere } from "./state/closeTabs";
export { canPopOut, popOutTab } from "./tabs/popOutTab";
export { activeTabKeyOf } from "./tabs/shownTabOrder";
export { tabGroupAttrs } from "./tabs/useTabDrag";
export { adoptSidePanels, handSidePanelsOut, isSidePanel, ownScopedPanelsOnly, ownSidePanelsAgain, ownSidePanelsOnly, sidePanelsHandedOut, takeSidePanelsBack } from "./state/panelHandOff";
export { isTabShown, panelOfTab } from "./state/tabPlace";
export { defineSurface, draftScope, panelKey, panelSurfaces, parsePanelKey, windowScope } from "./surface";
export { defineTabKind, panelTabs, type TabFaceProps, type TabMenuProps, type TabPageProps } from "./kind";
export { projectOfPanel } from "./surfaces";
export { panelKeys } from "./keys";
export { declaredWindowPanel, declareWindowPanel, tabKeysPanelKey } from "./panelHost";
export {
  allPanels,
  createPanelStore,
  dispatchPanel,
  installPanelStore,
  isPanelMounted,
  kindOf,
  movePanel,
  ownsPanel,
  panelsVersion,
  panelStateOf,
  peekPanel,
  restorePanelTabs,
  setPanelReplica,
  startPanelServerEvents,
  subscribePanels,
  surfaceOf,
  surfaceSpecOf,
  takePanels,
  usePanelOpen,
  usePanelState,
} from "./state/panelStore";
export { addTabBehind, closeTab, mapTabs, openInFocusedPane, openTab, patchTab, reopenInPanel, reopenOf, setPanelOpen, showPanelTab, showTab, splitPane, syncPanel, togglePanel } from "./state/actions";
export {
  agentTabKey,
  browserTab,
  chatKey,
  chatTab,
  childTab,
  childTabKey,
  hostOf,
  newChatTab,
  newChildTab,
  newTabKey,
  noteTab,
  subagentTab,
  terminalTab,
  terminalTitle,
} from "./tabData";

/** ほかの機能も読む保存の設定（宣言は ./storage.ts） */
export const panelSettings = {
  tabHidden: storage.settings.tabHidden,
  tabTwoLine: storage.settings.tabTwoLine,
  tabOverflow: storage.settings.tabOverflow,
  bottomHeight: storage.settings.bottomHeight,
  chatTabRowHidden: storage.settings.chatTabRowHidden,
  viewButtonHidden: storage.settings.viewButtonHidden
} as const;
export { PopoutTabWindow } from "./popout/PopoutTabWindow";
export { returnTabWindow, tabWindowPanel } from "./popout/tabWindow";
export { EXTERNAL_TAB_MIME, beginExternalTabDrag, endExternalTabDrag } from "./layout/externalTabDrag";
export { movingMimeOf, parseMovingTab } from "./tabs/tabTransfer";
export { TabVisibleContext } from "./tabs/tabPageContext";
export { useCoverableWidth } from "./useCoverableWidth";
export { PaneButton } from "./PaneButton";
export { WindowPinButton } from "./WindowPinButton";
