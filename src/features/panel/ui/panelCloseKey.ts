// 欄を閉じるキー（panelKeys.close = ./keys.ts）。⌘\ で右に分けるのはコマンド panel.splitRight（./contributes.ts）
import type { KeyboardEvent } from "react";
import { matchKeyOf } from "@/foundation/ui/commands";
import { consumeKey, type KeyInput } from "@/foundation/ui/lib/keys";
import { dialogOpen } from "@/foundation/ui/lib/overlays";
import { surfaceOf } from "@/features/panel/ui/state/panelStore";
import { panelKeys } from "./keys";
import type { PanelFrame } from "./PanelTools";
import type { PanelController } from "./usePanel";

/** 閉じるキーで欄を閉じるかを決める画面の様子（呼ぶ側が読んで渡す） */
export interface CloseKeyContext {
  /** 閉じるキーで閉じる欄か（欄の決まりの closeOnEsc。いつも開いておく欄・画面そのものの欄は閉じない） */
  closable: boolean;
  /** 押した所が、この欄のものか（中の入れ子の欄で押したキーは、その欄のもの） */
  own: boolean;
  /** ダイアログが開いているか（そちらを閉じるキーを先にする） */
  dialogOpen: boolean;
}

/** 閉じるキーで欄を閉じるか。中の部品が使ったキー（検索を閉じる・書き直しをやめるなど）と、日本語入力の変換中のキー（matchKeyOf が合わせない）では閉じない */
export const closesPanel = (e: KeyInput & { defaultPrevented: boolean }, { closable, own, dialogOpen }: CloseKeyContext): boolean =>
  matchKeyOf(e, panelKeys.close) && !e.defaultPrevented && closable && own && !dialogOpen;

/**
 * 欄の根（data-panel-key）の onKeyDown: ピントが中にあるとき、閉じるキーで欄を閉じる。
 * window でなく欄の根で聞くのは、ピントのある所から外へ順に受けるため（中の部品 → 欄 → 選んだチャットを外すキーなど、どこでも効くキー）。
 * 閉じたら外へは伝えない（1 回で 2 つ閉じないように）。開いているポップオーバー・メニューは先に受けて止めるので、ここには届かない（閉じるのを止めている間に、欄を触っていれば届く）
 */
export function closePanelOnKey(e: KeyboardEvent<HTMLElement>, panel: PanelController, frame: PanelFrame | undefined): void {
  // 閉じるキーでなければ、画面を探さない
  if (!matchKeyOf(e, panelKeys.close)) return;
  const rules = surfaceOf(panel.surface);
  const closes = closesPanel(e, {
    closable: panel.panelOpen && rules?.closeOnEsc === true && !rules.alwaysOpen && !frame?.fixed,
    own: e.target instanceof Element && e.target.closest("[data-panel-key]") === e.currentTarget,
    dialogOpen: dialogOpen(),
  });
  if (!closes) return;
  consumeKey(e);
  panel.close();
}
