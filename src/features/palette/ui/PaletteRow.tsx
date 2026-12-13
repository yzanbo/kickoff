// ⌘K の 1 行（押す・右クリック・選んでいる行の「キーを付ける」）・行の右クリックのメニュー・一覧の下のキーの案内（状態と操作は ./usePaletteState.ts、出す項目の計算は ./rowModel.ts）
import { AppWindow, CornerDownLeft, Keyboard, X, type LucideIcon } from "lucide-react";
import { useEffect, useEffectEvent, type MouseEvent } from "react";
import { KeyHint, useCommandKeys } from "@/foundation/ui/commands";
import { useNearViewport } from "@/foundation/ui/hooks/useNearViewport";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { pickerKeys } from "@/foundation/ui/kit/keys";
import type { OptionProps } from "@/foundation/ui/kit/list/useRovingList";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { cx } from "@/foundation/ui/lib/cx";
import type { Placement } from "@/foundation/ui/lib/floating";
import { paletteKeys } from "./keys";
import type { PaletteItem } from "./paletteItem";
import { actionLabel, footerHint, type RowAction } from "./rowModel";

/** 行で起きたこと: 押す（pick）・右クリック（menu）・「キーを付ける」（bindKey） */
type RowInput = "pick" | "menu" | "bindKey";
/** 行の受け手（どの行にも同じものを渡す。行ごとに作り直すと、↑↓ で一覧を描き直すたびに全部の行の中を描き直すため） */
export type RowHandler = (input: RowInput, item: PaletteItem, index: number, e: MouseEvent) => void;

/**
 * 1 行（index は一覧の中の位置）。右端に行のキー（keys か、keyCommand のいまのキー）を出し、選んでいる行（マウスを乗せた行も）で「キーを付ける」を出せる行は、
 * その右にボタンを置く（⌘K を閉じて設定の「ショートカット」のその行を開く。専用のキーは作らない）
 */
export function PaletteRow({ item, index, active, optionProps, onRow }: { item: PaletteItem; index: number; active: boolean; optionProps: OptionProps; onRow: RowHandler }) {
  const bindable = active && item.keyCommand !== undefined;
  return (
    <li role="option" {...optionProps} className={cx("palette-row", bindable && "bindable")} onContextMenu={(e) => onRow("menu", item, index, e)}>
      <button className={cx("palette-item", active && "active")} onClick={(e) => onRow("pick", item, index, e)}>
        {item.icon}
        <span className="palette-label">{item.label}</span>
        {item.chips}
        <span className="palette-hint">
          {item.hintMark}
          <span className="palette-hint-text">{item.hint}</span>
        </span>
        <span className="palette-keys">{item.keys !== undefined ? item.keys : item.keyCommand !== undefined && <KeyHint command={item.keyCommand} />}</span>
      </button>
      {bindable && <IconButton icon={Keyboard} size="sm" label="キーを付ける" className="palette-bind" onClick={(e) => onRow("bindKey", item, index, e)} />}
      {item.onNear && <NearTrigger onNear={item.onNear} />}
    </li>
  );
}

/** 描き足す行が見える所のこの距離（px）まで来たら描き足す（一覧の高さの半分ほど。スクロールが続きに追いつかないように） */
const NEAR_ROW_MARGIN = 200;

/** 見える所の手前まで来たら 1 回 onNear を呼ぶ（描き足すと行の鍵が変わり、新しい行がまた見張る） */
function NearTrigger({ onNear }: { onNear: () => void }) {
  const [ref, near] = useNearViewport<HTMLSpanElement>({ margin: NEAR_ROW_MARGIN });
  const fire = useEffectEvent(onNear);
  useEffect(() => {
    if (near) fire();
  }, [near]);
  return <span ref={ref} aria-hidden />;
}

const ACTION_ICONS: Record<RowAction, LucideIcon> = { open: CornerDownLeft, openInWindow: AppWindow, bindKey: Keyboard, forget: X };

/** 行の右クリックのメニュー（項目は rowActions が決める。⌘K の中に開く） */
export function PaletteRowMenu({ at, item, actions, onAct, onClose }: { at: Placement; item: PaletteItem; actions: readonly RowAction[]; onAct: (action: RowAction) => void; onClose: () => void }) {
  return (
    <PopupMenu at={at} label="行の操作" onClose={onClose}>
      {actions.map((action) => {
        const Icon = ACTION_ICONS[action];
        return (
          <MenuItem key={action} onSelect={() => onAct(action)}>
            <Icon size={14} /> {actionLabel(action, item)}
          </MenuItem>
        );
      })}
    </PopupMenu>
  );
}

/** 一覧の下の案内: 選んでいる行で使えるキー（Enter と、別ウィンドウで開ける行だけ ⌘Enter。キーは利用者が変えたものを出す。「キーを付ける」は出さない） */
export function PaletteFooter({ item }: { item: PaletteItem | undefined }) {
  const pick = useCommandKeys(pickerKeys.pick);
  const inWindow = useCommandKeys(paletteKeys.openInWindow);
  const hint = footerHint(item);
  if (!hint) return null;
  return (
    <div className="palette-footer bar">
      {pick !== null && (
        <span>
          <kbd>{pick}</kbd> {hint.pick}
        </span>
      )}
      {hint.openInWindow && inWindow !== null && (
        <span>
          <kbd>{inWindow}</kbd> 別ウィンドウで開く
        </span>
      )}
    </div>
  );
}
