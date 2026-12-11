// 入力欄への音声の差し込み（composer の composerSlots の voice。ui/contributes.ts が load で登録し、最初の描画の前に読み終える）
import type { KeyboardEvent } from "react";
import { matchKeyOf, useCommandKeys } from "@/foundation/ui/commands";
import { consumeKey } from "@/foundation/ui/lib/keys";
import type { ComposerVoiceHooks, ComposerVoiceModeInput, FieldBridge, FieldVoice, FieldVoiceMode } from "@/features/composer/ui";
import { DictationButton, DictationError } from "@/features/voice/ui/dictation/DictationButton";
import { insertDictation } from "@/features/voice/ui/dictation/dictationText";
import { useDictation } from "@/features/voice/ui/dictation/useDictation";
import { useVoiceMode } from "@/features/voice/ui/mode/useVoiceMode";
import { claimVoiceHandoff } from "@/features/voice/ui/mode/voiceHandoff";
import { VoiceModeButton, VoiceModePanel } from "@/features/voice/ui/mode/VoiceModePanel";
import { voiceKeys } from "./keys";

/** 起こした文を欄のキャレットの位置（選んでいればその範囲）に入れる */
function insertSpoken(bridge: FieldBridge, spoken: string, sendNow: boolean) {
  const { text, start, end } = bridge.read();
  const inserted = insertDictation(text, start, end, spoken);
  bridge.write(inserted.text, inserted.caret, sendNow);
}

/**
 * 文を書く欄 1 つの音声入力（チャット欄・送信待ちの書き直し・質問の「その他」）。
 * 起こした文をキャレットの位置（選んでいればその範囲）に入れる。録音中に送ると、止めて文字にして入れてから送る（finishAndSend）。
 * 録音の開始・停止のキー（voice.toggleDictation）で開始・停止、録音中・文字起こし中のやめるキー（voice.cancel）でやめる
 */
function useComposerFieldVoice(bridge: FieldBridge): FieldVoice {
  const dictation = useDictation({
    onText: (spoken, send) => insertSpoken(bridge, spoken, send),
  });
  const toggleKey = useCommandKeys(voiceKeys.toggleDictation);
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): boolean => {
    if (matchKeyOf(e, voiceKeys.toggleDictation)) {
      e.preventDefault();
      dictation.toggle();
    } else if (matchKeyOf(e, voiceKeys.cancel) && (dictation.recording || dictation.state.kind === "transcribing")) {
      consumeKey(e);
      dictation.cancel();
    } else return false;
    return true;
  };
  return {
    recording: dictation.recording,
    finishAndSend: () => void dictation.finish(true),
    onKeyDown,
    toggleKey,
    button: <DictationButton dictation={dictation} submitKey={bridge.submitKey} />,
    error: <DictationError dictation={dictation} />,
  };
}

/**
 * チャット欄の音声モード: 話し終わったら、すぐ送る（その間は文を書く欄を隠して音声モードの欄を出す。書きかけの文はそのまま残す）か、
 * 入力欄に入れる（音声モードの欄の下に文を書く欄を出したまま、キャレットの位置に足していく）。返答は読み上げる
 */
function useComposerVoiceMode(bridge: FieldBridge, input: ComposerVoiceModeInput): FieldVoiceMode {
  const voice = useVoiceMode({
    replies: input.replies,
    busy: input.busy,
    send: input.send,
    draft: input.draft,
    chatId: input.chatId,
    fill: (spoken) => insertSpoken(bridge, spoken, false),
  });
  /** 音声モードの間のやめるキー（チャット欄の枠で受ける。パネルを閉じるキーには渡さない） */
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): boolean => {
    if (!voice.active || !matchKeyOf(e, voiceKeys.cancel)) return false;
    consumeKey(e);
    voice.stop();
    return true;
  };
  return {
    active: voice.active,
    sends: voice.active && voice.delivery === "send",
    stop: voice.stop,
    onKeyDown,
    beforeSend: voice.beforeSend,
    noteSent: voice.noteSent,
    panel: voice.active ? <VoiceModePanel voice={voice} queueToggle={input.queueToggle} submitKey={bridge.submitKey} /> : null,
    button: <VoiceModeButton voice={voice} />,
  };
}

/** 入力欄に差し込む音声の hooks */
export const composerVoice: ComposerVoiceHooks = { useField: useComposerFieldVoice, useMode: useComposerVoiceMode, claimHandoff: claimVoiceHandoff };
