// キーを覚える欄（ショートカットの一覧の行の中に、押したチップの場所で開く）: 押したキーを守り（judge）にかけ、付けられれば覚えてすぐ閉じる。
// 断るキーは理由を出して次のキーを待ち、同じ場所のほかの操作が使うキーは「付け替える」を押すまで待つ（Enter・Esc は何も変えずに閉じる）。
// 「付け替える」は入力のすぐ右（Tab で次に移る所）、理由は行の下（行の幅いっぱい）に出す（キーの並びの幅に押し込むと、行が崩れるため）。
// Enter・Esc・Tab・⇧Tab を単独で押したときはふつうの欄と同じ動きで、その 4 つを付けるときは「特別なキー」のメニューから選ぶ。
// 付け替えるかを待つ間は、付け替え元の「まとまり › 名前」・効く場所・いまのキー・付け替えたあとを出し、「その行を見る」で付け替え元の行へ送る（ReassignSource）。
// 2 回押すキーを付けられる操作では、⌘・⌥・⌃ と一緒のキーのあと 1 秒だけ続きを待つ（行の下に案内と減っていく線。useKeyCapture）。
// この欄で押したキーは、どこでも効くキー（⌘K など）・ダイアログの Esc・アプリのメニューのキーとしては走らせない（keyCaptureProps と useKeyCapture）
import { ChevronDown, X } from "lucide-react";
import { useId, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { hasDigits, isCommand, keyCaptureProps, keyChipsText, keyLabel, type Command, type KeyClash, type KeyCombo, type KeyVerdict, type LocalKey } from "@/foundation/ui/commands";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { cx } from "@/foundation/ui/lib/cx";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { cancelsCapture, SPECIAL_KEYS } from "./keyCaptureModel";
import { KeyWaitHint } from "./KeyWaitHint";
import { ReassignSource } from "./ReassignSource";
import { useKeyCapture } from "./useKeyCapture";

/** 覚えなかったときの知らせ */
const NOTES = {
  needDigit: "数字のキー（1〜9）と一緒に押してください",
  unknown: "このキーは使えません。ほかのキーを押してください",
} as const;

/** 欄の下に出すもの: 断った・覚えなかった理由か、同じ場所のほかの操作が使っていて付け替えるかを待っているキー */
type Message = { kind: "note"; text: string } | { kind: "pending"; keys: readonly KeyCombo[]; clashes: readonly KeyClash[]; notes: readonly string[] };

export function KeyCaptureField({
  entry,
  judge,
  onSet,
  onRemove,
  removeBlocked,
  messageSlot,
  onClose,
  onLeave,
  onShowRow,
}: {
  entry: Command | LocalKey;
  /** 付ける前の守り（断る・付け替えるか聞く・付けてよい） */
  judge: (keys: readonly KeyCombo[]) => KeyVerdict;
  /** 覚えたキーを付ける（1〜9 をまとめて持つ項目は 9 つ。clashes は付け替えてほかの操作から外すキー、notes は付けたあとの知らせ） */
  onSet: (keys: readonly KeyCombo[], clashes: readonly KeyClash[], notes: readonly string[]) => void;
  /** いまのチップを外す（キーを足すときは null で、外すボタンを出さない） */
  onRemove: (() => void) | null;
  /** 外せない理由（閉じる・やめる・決めるの最後のキー）。あれば外すボタンを押せなくして、説明に出す */
  removeBlocked: string | null;
  /** 断る理由・ぶつかる操作を出す所（行の下。行が置く） */
  messageSlot: HTMLElement | null;
  /** 何も変えずに閉じる（Enter・Esc。ピントは開いたチップへ戻す） */
  onClose: () => void;
  /** ピントが欄の外へ出た（Tab・ほかを押した。ピントはそのまま） */
  onLeave: () => void;
  /** 付け替え元の行へ送って光らせる（欄は開いたまま） */
  onShowRow: (id: string) => void;
}) {
  const [message, setMessage] = useState<Message | null>(null);
  const pending = message?.kind === "pending" ? message : null;
  const messageId = useId();
  const menu = useContextMenu();
  const wrapRef = useRef<HTMLSpanElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const digits = hasDigits(entry);
  // どこでも効く操作には Enter・Esc・Tab・⇧Tab を付けられない（欄や一覧で使うキー）ので、選ぶメニューを出さない。1〜9 の項目は数字と一緒に押す
  const special = !digits && !isCommand(entry);

  // 押したキー・選んだ特別なキーを守りにかける（付けられれば付けて閉じる）
  const offer = (keys: readonly KeyCombo[]) => {
    const verdict = judge(keys);
    if (verdict.kind === "ok") {
      onSet(keys, [], verdict.notes);
      return;
    }
    setMessage(verdict.kind === "refuse" ? { kind: "note", text: verdict.reason } : { kind: "pending", keys, clashes: verdict.clashes, notes: verdict.notes });
  };
  const { held, setHeld, waiting, onKeyDown, onKeyUp } = useKeyCapture(entry, {
    set: offer,
    close: onClose,
    // 覚えなかった理由を出す（押していた修飾キーの表示は消す）
    refuse: (kind) => {
      setHeld("");
      setMessage({ kind: "note", text: NOTES[kind] });
    },
  });
  // 特別なキーを選んだ（メニューを開く前に押していた修飾キーの表示は消す）
  const pickSpecial = (combo: KeyCombo) => {
    setHeld("");
    offer([combo]);
  };

  // 欄の中（付け替える・特別なキー・外すのボタン）と、開いた「特別なキー」のメニューへ移ったときは閉じない
  const onBlur = (e: FocusEvent<HTMLSpanElement>) => {
    if (menu.isOpen || e.currentTarget.contains(e.relatedTarget)) return;
    onLeave();
  };
  // 欄の中のボタンで Esc を押したら、欄だけを閉じる（入力のところと同じく何も変えない。ダイアログは閉じない）
  const onButtonKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    if (e.target === inputRef.current || menu.isOpen || !cancelsCapture(e)) return;
    consumeKey(e, { immediate: true });
    onClose();
  };

  // メニューを閉じたら: Esc で閉じた（ピントがどこにもない）なら欄へ戻して続けてキーを押せるように、ほかを押して閉じたなら欄も閉じる
  // （閉じたあとのピントは、メニューが消えてから決まるので次の描画で見る）。選んだキーが断られたときも欄へ戻す
  const closeMenu = () => {
    menu.close();
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active === null || active === document.body) inputRef.current?.focus();
      else if (!wrapRef.current?.contains(active)) onLeave();
    });
  };

  const lines = message === null ? [] : message.kind === "pending" ? message.clashes.map((clash) => clash.message) : [message.text];
  return (
    <span ref={wrapRef} className="shortcut-capture" {...keyCaptureProps} onBlur={onBlur} onKeyDown={onButtonKeyDown}>
      <input
        ref={inputRef}
        type="text"
        className="shortcut-capture-input"
        readOnly
        autoFocus
        // 修飾キーを押している間はそれを、続きを待つ間は 1 つ目を、付け替えを待つ間はそのキー（押したキー 1 つか 1〜9 の 9 つなので、チップは 1 つ）を出す
        value={held ? `${held}…` : waiting ? `${keyLabel(waiting)} …` : pending ? keyChipsText(entry, pending.keys) : ""}
        placeholder={digits ? "修飾キーと数字を押す" : "キーを押す"}
        aria-label={`${entry.title}の新しいキー`}
        aria-describedby={lines.length > 0 ? messageId : undefined}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
      />
      {pending && (
        <button type="button" className="btn" data-size="sm" onClick={() => onSet(pending.keys, pending.clashes, pending.notes)}>
          付け替える
        </button>
      )}
      {special && (
        <button type="button" className="btn shortcut-capture-special" data-size="sm" aria-haspopup="menu" aria-expanded={menu.isOpen} onClick={(e) => menu.toggle(e)}>
          特別なキー
          <ChevronDown size={12} aria-hidden />
        </button>
      )}
      {onRemove && <IconButton icon={X} size="xs" iconSize={12} label="このキーを外す" title={removeBlocked ?? undefined} disabled={removeBlocked !== null} onClick={onRemove} />}
      {/* 断る理由・ぶつかる操作（行の下）。読み上げが拾えるよう、欄を開いている間はいつも置き、空なら場所を取らない */}
      {messageSlot && waiting && createPortal(<KeyWaitHint first={waiting} />, messageSlot)}
      {messageSlot &&
        createPortal(
          <span id={messageId} role="status" className={cx("shortcut-capture-note", lines.length === 0 && "empty")}>
            {pending ? pending.clashes.map((clash) => <ReassignSource key={clash.entry.id} clash={clash} onShowRow={onShowRow} />) : lines.map((line) => <span key={line}>{line}</span>)}
          </span>,
          messageSlot,
        )}
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label="特別なキー" ignore=".shortcut-capture-special" onClose={closeMenu}>
          {SPECIAL_KEYS.map((combo) => (
            <MenuItem key={combo} onSelect={() => pickSpecial(combo)}>
              {keyLabel(combo)}
            </MenuItem>
          ))}
        </PopupMenu>
      )}
    </span>
  );
}
