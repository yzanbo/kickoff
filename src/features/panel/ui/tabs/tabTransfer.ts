// ブラウザ・チャットのタブを、ウィンドウをまたいでドラッグで移す（Chrome と同じ）: 別ウィンドウのタブを元の欄（ツールパネル・チャットのパネル）の
// タブの列に落とすと戻り、元の欄のタブを別ウィンドウのタブの列に落とすとそこへ移る。webview はウィンドウをまたげないので、ブラウザは移した先でいまのページを開き直す。
// 落とした側がタブを開き、元の欄（ほかのウィンドウなら知らせ tabMovedOut で）は後始末なしで閉じる（チャットはサイドバーとの連動で足し直されないよう、表示だけ消したことにする）
import { useEffect } from "react";
import { windowBus, type WindowBus } from "@/foundation/ui/navigation/windowBus";
import { thisWindowId } from "@/foundation/ui/navigation/windowId";
import { panelTabs, type AnyTabKind, type TransferredTab } from "@/features/panel/ui/kind";
import { closeTab, openTab } from "@/features/panel/ui/state/actions";
import { kindOf, peekPanel, surfaceSpecOf } from "@/features/panel/ui/state/panelStore";
import type { PanelKind } from "@/features/panel/ui/surface";
import type { PanelTab } from "@/features/panel/ui/panelTypes";

/** 渡すもの（どのウィンドウの、どの欄の、どのタブか。window はウィンドウの ID） */
interface MovingTab {
  window: string;
  panel: string;
  tab: PanelTab;
}

/** 移せるタブの種類ごとの dataTransfer の型（同じアプリのウィンドウの間なら、独自の型も渡る。受ける欄は、出す種類で受け取れる型だけを見る） */
export const movingMimeOf = (kind: string): string => `application/x-kickoff-moving-tab-${kind}`;

/** 移せる種類（種類の transfer があるもの） */
const movableKinds = (): AnyTabKind[] => panelTabs.items().filter((k) => k.transfer);

// ほかのウィンドウ・ほかの欄とタブをやり取りする欄か（渡す側と受ける側で同じ決まりを見る）
const crossesWindows = (panel: string): boolean => surfaceSpecOf(panel)?.dragAcross !== false;

/** ドラッグを始めたタブを、ほかのウィンドウでも受け取れるよう dataTransfer に入れる（移せない種類は入れない） */
export function writeMovingTab(data: DataTransfer, panel: string, tab: PanelTab): void {
  const transfer = kindOf(tab).transfer;
  if (transfer && crossesWindows(panel)) data.setData(movingMimeOf(tab.kind), JSON.stringify({ window: thisWindowId(), panel, tab: transfer.save(tab) }));
}

/** この欄（出す種類）で受け取れる、移しているタブの型（なければ null） */
export function movingMimeFor(types: readonly string[], shows: (kind: PanelKind) => boolean, panel: string): string | null {
  if (!crossesWindows(panel)) return null;
  for (const kind of movableKinds()) if (shows(kind.transfer!.shownAs) && types.includes(movingMimeOf(kind.id))) return movingMimeOf(kind.id);
  return null;
}

/** 渡された形をその種類のタブに（知らない種類・形が合わなければ null） */
export function loadTransferredTab(value: unknown): PanelTab | null {
  if (typeof value !== "object" || value === null) return null;
  const tab = value as Partial<TransferredTab>;
  if (typeof tab.key !== "string") return null;
  return (movableKinds().find((k) => k.id === tab.kind)?.transfer!.load(tab as TransferredTab) as PanelTab | null | undefined) ?? null;
}

/** dataTransfer の中身を読む（形が合わなければ null） */
export function parseMovingTab(raw: string): MovingTab | null {
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== "object" || v === null) return null;
    const { window: from, panel, tab } = v as { window?: unknown; panel?: unknown; tab?: unknown };
    const loaded = loadTransferredTab(tab);
    return typeof from === "string" && typeof panel === "string" && loaded ? { window: from, panel, tab: loaded } : null;
  } catch {
    return null;
  }
}

/** 元の欄から閉じる（後始末なし。種類によっては表示だけ消したことにする）。もうなければ何もしない */
function closeMoved(panel: string, key: string, dismiss: boolean): void {
  if (peekPanel(panel)?.tabs.some((t) => t.key === key)) closeTab(panel, key, { dismiss, keep: true });
}

/**
 * 落とされたタブをこの欄に開き、元の欄から閉じる（このウィンドウの欄ならここで、ほかのウィンドウなら知らせて）。開いたタブのキーを返す
 */
export function takeMovingTab(panel: string, moving: MovingTab, bus: WindowBus = windowBus): string {
  const { tab } = moving;
  openTab(panel, tab);
  const dismiss = kindOf(tab).transfer?.dismiss === true;
  if (moving.window !== thisWindowId()) bus.post("tabMovedOut", { window: moving.window, panel: moving.panel, key: tab.key, dismiss });
  else if (moving.panel !== panel) closeMoved(moving.panel, tab.key, dismiss);
  return tab.key;
}

/** このウィンドウ（here は ID）のこの欄から、ほかのウィンドウへ移したタブを、知らせが届いたら閉じる（後始末はしない）。やめるときは返り値を呼ぶ */
export const closeMovedOutTabs = (panel: string, bus: WindowBus = windowBus, here = thisWindowId()): (() => void) =>
  bus.on("tabMovedOut", (m) => {
    if (m.window === here && m.panel === panel) closeMoved(panel, m.key, m.dismiss);
  });

/** タブの列: ほかのウィンドウへ移したタブを閉じる（closeMovedOutTabs） */
export const useMovedOutTabs = (panel: string): void => useEffect(() => closeMovedOutTabs(panel), [panel]);
