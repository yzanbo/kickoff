// ツールパネル（その別ウィンドウ・画面だけの別ウィンドウを含む）の中を描いているかを知らせる Context（ToolViewContent が入れる）。
// 右の欄・全ノートの画面・独立のノートの別ウィンドウ（NotePopoutPage）では false のまま
import { createContext, useContext } from "react";

export const InToolPanelContext = createContext(false);

/** ツールパネル（その別ウィンドウ・画面だけの別ウィンドウを含む）の中なら true */
export const useInToolPanel = (): boolean => useContext(InToolPanelContext);
