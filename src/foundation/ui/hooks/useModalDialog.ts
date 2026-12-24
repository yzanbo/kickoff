import { useEffect, useEffectEvent, useRef, type DragEvent, type FocusEvent, type MouseEvent, type RefObject, type SyntheticEvent } from "react";
import { fromInnerOverlay, nextModalOrder, openModal } from "@/foundation/ui/lib/overlays";
import { usePageVisible } from "./pageVisible";
import { useLatest } from "./useLatest";

/** 中の操作を、ダイアログを描いた元の部品（右クリックのメニューを持つ発言・押すと開く行など）に伝えない */
const keepInside = (e: SyntheticEvent) => e.stopPropagation();

/** ダイアログの上に落とした物を、後ろの部品（ファイルを受ける入力欄など）に渡さない。既定の動き（落としたファイルを開く）も止める */
const dropNothing = (e: DragEvent) => {
  e.preventDefault();
  e.stopPropagation();
};

/**
 * 開いたらすぐモーダルで出す <dialog>。Esc・背景・close() で閉じると onClose を呼ぶ。返り値の ref と dialogProps を <dialog> に渡す（onClose を直に書かない）。
 * 画面が隠れたら（PageVisible・Activity）、閉じずに引っ込め、戻ったら出し直す（top layer に残ると、見えないダイアログのせいで画面全体が押せなくなる。書きかけは残る）。
 * closeOnBackdrop: 外側（背景）を押したら閉じる / focusSelf: 開いた直後にダイアログ自体にピントを置く（最初のボタンに枠が出ないように）/
 * ref: 呼ぶ側が持つ要素の ref を使う（ダイアログの骨組み Dialog の dialogRef）
 */
export function useModalDialog({
  onClose,
  closeOnBackdrop = true,
  focusSelf = false,
  ref: given,
}: {
  onClose: () => void;
  closeOnBackdrop?: boolean;
  focusSelf?: boolean;
  ref?: RefObject<HTMLDialogElement | null>;
}) {
  const own = useRef<HTMLDialogElement>(null);
  const ref = given ?? own;
  const visible = usePageVisible();
  const closed = useLatest(onClose);
  const closesOutside = useLatest(closeOnBackdrop);
  /** 出しているか（まだ出していない・画面が隠れて引っ込めている間は false） */
  const shown = useRef(false);
  const order = useRef<number | null>(null);
  /** ダイアログの中で最後にピントのあった所（引っ込めて出し直したときに戻す） */
  const focused = useRef<HTMLElement | null>(null);

  const show = useEffectEvent(() => {
    const dialog = ref.current;
    if (!dialog) return;
    // ??= は React Compiler が扱えない（この hook の最適化が外れ、ビルドが止まる）
    if (order.current === null) order.current = nextModalOrder();
    shown.current = true;
    const forget = openModal(dialog, {
      order: order.current,
      focus: () => {
        const last = focused.current;
        if (last && dialog.contains(last)) last.focus({ preventScroll: true });
        else if (focusSelf) dialog.focus();
      },
      closesOutside: () => closesOutside.current,
    });
    return () => {
      forget();
      // 部品ごと外した（もう文書にない）なら、閉じるものはない。残っていれば、画面が隠れた
      if (!dialog.isConnected || !dialog.open) return;
      shown.current = false;
      dialog.close();
    };
  });
  useEffect(() => (visible ? show() : undefined), [visible]);

  /** 閉じる（引っ込めている間は、閉じた知らせが届かないので直に伝える） */
  const close = () => {
    if (shown.current) ref.current?.close();
    else closed.current();
  };
  return {
    ref,
    close,
    dialogProps: {
      onClose: (e: SyntheticEvent<HTMLDialogElement>) => {
        // 閉じたことにしないもの: 中に描いたダイアログの close（React は部品の木で外側へも伝える）・重ね直して、また開いている・画面が隠れて引っ込めた
        if (e.target !== e.currentTarget || e.currentTarget.open || !shown.current) return;
        closed.current();
      },
      onFocus: (e: FocusEvent<HTMLDialogElement>) => {
        if (!fromInnerOverlay(e)) focused.current = e.target;
      },
      onClick: (e: MouseEvent<HTMLDialogElement>) => {
        keepInside(e);
        if (closeOnBackdrop && e.target === e.currentTarget) close();
      },
      onDoubleClick: keepInside,
      onContextMenu: keepInside,
      onDragEnter: dropNothing,
      onDragOver: dropNothing,
      onDragLeave: keepInside,
      onDrop: dropNothing,
    },
  };
}
