import "./InlineName.css";
import { Check, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { matchKeyOf } from "@/foundation/ui/commands";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { IconButton } from "./IconButton";
import { fieldKeys } from "./keys";

/** 欄の終わり方（commit = 決めるキー・✓ / blur = ほかの所を押してピントが外れた / cancel = やめるキー・✕） */
export type InlineNameEnd = "commit" | "blur" | "cancel";

interface Props {
  initial?: string;
  placeholder?: string;
  className?: string;
  /** 文字数の上限（グループ名は 60、チャット名は 100） */
  maxLength?: number;
  /** 入力欄のすぐ左に添える文（チャットのタスクの番号など。名前には含めず、直せない） */
  prefix?: string;
  /** 入力欄のすぐ右に添える文（ノートの拡張子など。名前には含めない） */
  suffix?: string;
  /** 開いたときに選ぶ範囲の始まり（既定は 0 = 全体。頭の日付を残して後ろだけを書き換えてもらうときなど） */
  selectFrom?: number;
  /** 書いた名前を使えないときの理由（使えるなら null）。理由があれば欄の下に出し、決めるキー・✓ では決めない（フォーカスを外すと取り消し） */
  validate?: (name: string) => string | null;
  /** 空にして決められるか（onSubmit に空を渡す。名前を外すと、ほかの呼び名に戻るもの）。既定は、空ならやめたのと同じ */
  allowEmpty?: boolean;
  /** 横に決定・取り消しのボタンを出すか（既定は出す。狭い木の行は出さず、決めるキー（Enter）・ピントを外すで決め、やめるキー（Esc）でやめる。Finder と同じ） */
  buttons?: boolean;
  /** 閉じたら、開く前にピントのあった所へ戻すか（既定は戻す。閉じたあとのピントを使う側が決めるときは戻さない） */
  restoreFocus?: boolean;
  /** 新しい名前に決めた（end はどう終えたか） */
  onSubmit: (name: string, end: Exclude<InlineNameEnd, "cancel">) => void;
  /** やめた・名前を変えずに終えた（決めるキー・ピントを外したときも、元の名前のまま・空ならこちら。end で見分ける。typed は終えたときの欄の文字で、空にしたかが分かる） */
  onCancel: (end: InlineNameEnd, typed: string) => void;
}

/**
 * その場で名前を入力・変更する欄（決めるキー fieldKeys.commit（Enter）・フォーカスを外すと決定、やめるキー fieldKeys.cancel（Esc）で取り消し）。
 * 横の ✓ / ✕ でも決定・取り消しできる（押しても入力欄からフォーカスが外れないようにして、二重に動かない）。
 * validate があれば書くたびに確かめ、使えない名前なら理由を欄の下に出して決めさせない（同じ名前のビューなど）
 */
export function InlineName({ initial = "", placeholder, className, maxLength = 60, prefix, suffix, selectFrom = 0, validate, allowEmpty = false, buttons = true, restoreFocus = true, onSubmit, onCancel }: Props) {
  const [value, setValue] = useState(initial);
  // 元の名前のまま・空は、新しい名前ではないので確かめない
  const trimmed = value.trim();
  const error = validate && trimmed && trimmed !== initial ? validate(trimmed) : null;
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const errorId = useId();
  // 開く前にピントのあった所（木・タブ・ボタンなど）。閉じたらそこへ戻す
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    // 開発の StrictMode で付け直したときは、ピントがもうこの欄にあるので、初めに覚えた所を残す
    if (document.activeElement !== ref.current) opener.current = document.activeElement;
    ref.current?.focus();
    const input = ref.current;
    if (input && selectFrom > 0) {
      input.setSelectionRange(selectFrom, input.value.length);
      // 狭い欄でも頭（残す日付など）から見せる（選んだ範囲の終わりまでスクロールして、頭が隠れるため）
      input.scrollLeft = 0;
    } else input?.select();
    if (!restoreFocus) return;
    return () => {
      // 欄と一緒にピントが消えたら（決めるキー・やめるキー・✓ ✕ で閉じた）、開く前の所へ戻す（木なら続けて ↑↓ で動けるように）。
      // ほかを押して閉じたときは、押した所のピントを奪わない
      const back = opener.current;
      const lost = document.activeElement === null || document.activeElement === document.body;
      if (lost && back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
    };
  }, []);

  const finish = (end: InlineNameEnd) => {
    if (done.current) return;
    // 使えない名前は、決めるキー・✓ では決めずに書き直してもらう（フォーカスを外したときは取り消しにする）
    if (end === "commit" && error) return;
    done.current = true;
    const name = value.trim();
    if (end !== "cancel" && (name || allowEmpty) && name !== initial && !error) onSubmit(name, end);
    else onCancel(end, name);
  };

  // ボタンを押したときに入力欄のフォーカスが外れる（＝決定される）のを防ぐ
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  return (
    <span className="inline-name-wrap" onClick={(e) => e.stopPropagation()}>
    {prefix && <span className="inline-name-prefix">{prefix}</span>}
    <input
      ref={ref}
      type="text"
      className={`inline-name ${className ?? ""}`}
      value={value}
      placeholder={placeholder}
      maxLength={maxLength}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        // 日本語入力の変換確定の Enter では決定しない（matchKeyOf が合わせない）
        if (matchKeyOf(e, fieldKeys.commit)) {
          // ここで使い切る（欄を閉じてピントを戻した先がボタンのとき、同じ Enter の続き（keypress）で、そのボタンが押されないように）
          e.preventDefault();
          finish("commit");
        } else if (matchKeyOf(e, fieldKeys.cancel)) {
          // 取り消しだけにする（同じ Esc で、欄を囲むポップオーバー・右の欄・設定などの <dialog> まで閉じないように）
          consumeKey(e, { immediate: true });
          finish("cancel");
        }
      }}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
      onBlur={() => finish("blur")}
    />
    {error && (
      <span id={errorId} className="inline-name-error" role="alert">
        {error}
      </span>
    )}
    {suffix && <span className="inline-name-suffix">{suffix}</span>}
    {buttons && (
      <>
        <IconButton
          size="sm"
          icon={Check}
          label="決定"
          command={fieldKeys.commit}
          iconSize={13}
          className="inline-name-ok"
          type="button"
          disabled={Boolean(error)}
          onMouseDown={keepFocus}
          onClick={() => finish("commit")}
        />
        <IconButton
          size="sm"
          icon={X}
          label="取り消し"
          command={fieldKeys.cancel}
          iconSize={13}
          type="button"
          onMouseDown={keepFocus}
          onClick={() => finish("cancel")}
        />
      </>
    )}
    </span>
  );
}
