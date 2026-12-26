import { useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent, type RefObject, type TextareaHTMLAttributes } from "react";
import { flushSync } from "react-dom";
import { useKeyOverrides } from "@/foundation/ui/commands";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { useFieldMemory, wasFieldRestored } from "@/foundation/ui/hooks/useFieldMemory";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { NO_VOICE, useFieldVoice, type FieldBridge } from "./composerSlots";
import { fieldKeyAction, heldSubmitHow, type FieldKeys, type SubmitHow } from "./messageFieldModel";
import { useHeldModifiers } from "./useHeldModifiers";

export interface MessageFieldInput {
  value: string;
  onChange: (text: string) => void;
  /** 送る・決める（keys のキー・送信ボタン。録音中なら文字にして入れてから） */
  onSubmit: (how: SubmitHow) => void;
  /** やめるキー（keys.cancel）でやめる（渡さなければ、そのキーはパネルを閉じるのに任せる） */
  onCancel?: () => void;
  /** 欄のキー（キーの登録の一覧の項目。チャット欄は送る・いま・あとで、書き直しの欄は保存・やめる、ほかの欄は決める・やめる） */
  keys: FieldKeys;
  /** 先に見るキー（候補の一覧・前の発言の呼び出し。扱ったら true） */
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  /** false なら音声入力なし（吹き出しの書き直し） */
  voice?: boolean;
  /** 声を文字にした文を入れる直前（質問の「その他」を選ぶ） */
  onVoiceInsert?: () => void;
  /** 開いたら文の終わりにピントを置く（離れる前のピントとキャレットを戻したときは、そちらを優先する） */
  focusEnd?: boolean;
  /** 欄の鍵（下書きの残す先など）。渡すと、離れる瞬間にピントがあれば、戻ったときにピントとキャレットを戻す（useFieldMemory） */
  memoryKey?: string;
  /** 欄の要素（候補・前の発言の呼び出しなど、欄を作る前に要る hooks と分け合うとき。省けば中で作る） */
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  /** 欄からピントが出ても、押している修飾キーで光らせたボタンを消さない（チャット欄。枠の外へ出たときに呼ぶ側が消す） */
  keepHeldOnBlur?: boolean;
}

/**
 * 文を書く欄の芯の状態（チャット欄・送信待ちの書き直し・質問の「その他」・吹き出しの書き直しで共通）:
 * 呼ぶ側が渡したキー（keys）で送る・やめる（変換中のキーは変換に使う）・⇧Enter で改行（入力欄の既定）・押している修飾キー（held）・
 * 音声入力（composerSlots の voice。録音中に送ると、止めて文字にして入れてから送る）。
 * 欄は MessageField に渡し、マイクのボタン（voice.button）・失敗の文（voice.error）は呼ぶ側が置く
 */
export function useMessageField(input: MessageFieldInput) {
  const { value, onChange, onSubmit, onCancel, keys, voice: voiceOn = true, focusEnd = false, keepHeldOnBlur = false, memoryKey } = input;
  const ownRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = input.textareaRef ?? ownRef;
  const held = useHeldModifiers();
  const keyOverrides = useKeyOverrides();
  // 録音中に送ったときの送り方（読むのは、送ると頼んで起こした文を入れる write だけ。起こすのに失敗しても、起こし直して同じ送り方で送れるよう残す）
  const pendingSubmit = useRef<SubmitHow | null>(null);
  const submitRef = useLatest(onSubmit);
  const bridge: FieldBridge = {
    read: () => {
      const el = textareaRef.current;
      const text = el?.value ?? value;
      return { text, start: el?.selectionStart ?? text.length, end: el?.selectionEnd ?? text.length };
    },
    write: (text, caret, sendNow) => {
      const insert = () => {
        input.onVoiceInsert?.();
        onChange(text);
      };
      if (sendNow) {
        const how = pendingSubmit.current ?? "plain";
        pendingSubmit.current = null;
        // 送る関数は描いた文を読むので、入れた文と選びを描き終えてから、描き直した関数で送る
        flushSync(insert);
        submitRef.current(how);
      } else {
        insert();
        requestAnimationFrame(() => {
          const el = textareaRef.current;
          el?.focus();
          el?.setSelectionRange(caret, caret);
        });
      }
    },
    submitKey: keys.submit,
  };
  const slotVoice = useFieldVoice(bridge);
  const voice = voiceOn ? slotVoice : NO_VOICE;
  // 離れる前にこの欄で書いていたら、ピントとキャレットを戻す（下の「文の終わりから」より先に）
  useFieldMemory(memoryKey, textareaRef);
  // 開いたら文の終わりから書き始める（離れる前のキャレットを戻したときは動かさない）
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!focusEnd || !el || (memoryKey && wasFieldRestored(memoryKey))) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  /** 送る（録音中なら、止めて文字にして入れてから） */
  const submit = (how: SubmitHow) => {
    if (!voice.recording) return onSubmit(how);
    pendingSubmit.current = how;
    voice.finishAndSend();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    held.track(e);
    const action = fieldKeyAction(e, keys, {
      recording: voice.recording,
      cancellable: onCancel !== undefined,
      caller: () => input.onKeyDown?.(e) ?? false,
      voice: () => voice.onKeyDown(e),
    });
    if (action?.kind === "submit") {
      e.preventDefault();
      submit(action.how);
    } else if (action?.kind === "held") {
      e.preventDefault();
    } else if (action?.kind === "cancel") {
      consumeKey(e);
      onCancel?.();
    }
  };
  return {
    value,
    onChange,
    textareaRef,
    /** 音声とつなぐ API（音声モードも同じ欄に入れる） */
    bridge,
    voice,
    /** 押している修飾キー（枠ごと見る欄は、枠の keydown・keyup で track し、ピントが枠の外へ出たら clear する） */
    held,
    /** 押している修飾キーで光らせる送り方（「いま」「あとで」のキーの修飾キーをちょうど押しているとき。いまのキーで決める） */
    heldHow: heldSubmitHow(held.held, keys, keyOverrides),
    submit,
    onKeyDown,
    onKeyUp: (e: KeyboardEvent<HTMLTextAreaElement>) => held.track(e),
    onBlur: (_e: FocusEvent<HTMLTextAreaElement>) => {
      if (!keepHeldOnBlur) held.clear();
    },
  };
}

export type MessageFieldState = ReturnType<typeof useMessageField>;

type TextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "onKeyDown" | "onKeyUp" | "onBlur" | "onSelect">;

/** 文を書く欄（textarea はこれだけ）。高さは CSS の field-sizing。onCaret は打つ・選ぶたびのキャレットの位置（候補） */
export function MessageField({ field, onCaret, ...rest }: TextareaProps & { field: MessageFieldState; onCaret?: (at: number) => void }) {
  const { textareaRef, value, onChange, onKeyDown, onKeyUp, onBlur } = field;
  return (
    <textarea
      ref={textareaRef}
      {...rest}
      value={value}
      onChange={(e) => {
        onChange(e.target.value);
        onCaret?.(e.target.selectionStart);
      }}
      onSelect={onCaret && ((e) => onCaret(e.currentTarget.selectionStart))}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={onBlur}
    />
  );
}
