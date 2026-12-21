import "./VoiceModePanel.css";
import { useRef, type ReactNode } from "react";
import { useLevelVar } from "@/features/voice/ui/capture/levelChannel";
import { AudioLines, SendHorizontal, SkipForward, TextCursorInput, Volume2, VolumeX, X } from "lucide-react";
import { useCommandKeys, type KeyEntry } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { CloseButton, IconButton } from "@/foundation/ui/kit/IconButton";
import { Segmented, type SegmentOption } from "@/foundation/ui/kit/Segmented";
import type { VoiceMode, VoiceDelivery } from "./useVoiceMode";

/** 話し終わったときの扱いの選択肢（入れたあとに送るキー sendKey を説明に添える。キーがなければ添えない） */
function deliveryOptions(sendKey: string | null): SegmentOption<VoiceDelivery>[] {
  return [
    { value: "send", label: "すぐ送る", icon: SendHorizontal, tip: "すぐ送る（話し終わって少し黙ると送ります。AI が作業中なら、右の「いま / あとで」で送ります）" },
    { value: "fill", label: "入力欄に入れる", icon: TextCursorInput, tip: `入力欄に入れる（起こした文をチャット欄に残します。直してから${sendKey ? ` ${sendKey} で` : ""}送ります）` },
  ];
}

/** 様子ごとの見出し */
function stateText(voice: VoiceMode): string {
  const { state } = voice;
  const fill = voice.delivery === "fill";
  switch (state.kind) {
    case "listening":
      if (state.heard) return fill ? "聞いています…（話し終わって少し黙ると、入力欄に入れます）" : "聞いています…（話し終わって少し黙ると送ります）";
      if (voice.busy) return voice.muted ? "AI が作業中です（読み上げは止めています。次に送ると、また読み上げます）" : "AI が作業中です。話しかけてもかまいません";
      return "どうぞ、話してください";
    case "transcribing":
      return "文字にしています…";
    case "speaking":
      return "AI が話しています…（話しかけると止まります）";
    default:
      return "マイクを準備しています…";
  }
}

/** チャット欄の下の道具の波形のボタン（音声モードを始める・終える） */
export function VoiceModeButton({ voice }: { voice: VoiceMode }) {
  return (
    <IconButton
      size="lg"
      icon={AudioLines}
      label={voice.active ? "音声モードを終了" : "音声モード"}
      title={
        voice.active
          ? "音声モードを終了"
          : voice.ready
            ? voice.speechEnabled
              ? "音声モード（話し終わったら送るか入力欄に入れ、AI の返答の文章を読み上げます。AI の作業中も聞き続け、読み上げ中に話すと止まります）"
              : "音声モード（話し終わったら送るか入力欄に入れます。AI の作業中も聞き続けます）"
            : "音声入力の準備ができていません。押すと設定の「音声入力」を開きます"
      }
      iconSize={16}
      active={voice.active}
        className={cx("attach-button voice-mode-button", !voice.ready && "unready")}
      type="button"
      aria-pressed={voice.active}
      onClick={voice.active ? voice.stop : voice.start}
    />
  );
}

/**
 * 音声モードの間、チャット欄の上に出す音声モードの欄: マイクの音量で大きさの変わる丸・いまの様子・起こした自分の文・失敗の文と、
 * 聞いている間の「話し終えた」（黙るのを待たない）・読み上げ中の「読み上げを止める」・終了。
 * 下の行で、話し終わったときの扱い・作業中の送り方（queueToggle）・自動読み上げを切り替える。
 * submitKey はチャット欄の送るキー（入力欄に入れるときの説明に添える）
 */
export function VoiceModePanel({ voice, queueToggle, submitKey }: { voice: VoiceMode; queueToggle?: ReactNode; submitKey: KeyEntry }) {
  const orb = useRef<HTMLSpanElement>(null);
  useLevelVar(voice.subscribeLevel, "--voice-level", orb);
  const sendKey = useCommandKeys(submitKey);
  const { state } = voice;
  const fill = voice.delivery === "fill";
  const SpeechIcon = voice.speechEnabled ? Volume2 : VolumeX;
  return (
    <div className={cx("voice-mode", `voice-mode-${state.kind}`)}>
      <div className="voice-mode-main">
        <span ref={orb} className="voice-mode-orb" aria-hidden>
          <AudioLines size={18} />
        </span>
        <div className="voice-mode-body" role="status" aria-live="polite">
          <b className="voice-mode-state">{stateText(voice)}</b>
          {voice.heard && <span className="voice-mode-heard">あなた: {voice.heard}</span>}
          {voice.error && (
            <span className="voice-mode-error">
              <ErrorText message={voice.error} />
              <CloseButton label="閉じる" iconSize={13} type="button" onClick={voice.dismissError} />
            </span>
          )}
        </div>
        <div className="voice-mode-actions">
          {state.kind === "listening" && state.heard && (
            <button type="button" className="pill voice-mode-action" onClick={voice.sendNow} title={fill ? "黙るのを待たずに、ここまでを入力欄に入れる" : "黙るのを待たずに、ここまでを送る"}>
              {fill ? <TextCursorInput size={13} aria-hidden /> : <SendHorizontal size={13} aria-hidden />}
              話し終えた
            </button>
          )}
          {state.kind === "speaking" && (
            <button type="button" className="pill voice-mode-action" onClick={voice.skip} title="読み上げを止める（次に送るか、作業が終わるまで読みません）">
              <SkipForward size={13} aria-hidden />
              読み上げを止める
            </button>
          )}
          <button type="button" className="pill voice-mode-action voice-mode-end" onClick={voice.stop}>
            <X size={13} aria-hidden />
            終了
          </button>
        </div>
      </div>
      <div className="voice-mode-options">
        <div className="voice-mode-option-group">
          <span className="voice-mode-option-label">話し終わったら</span>
          <Segmented<VoiceDelivery> value={voice.delivery} options={deliveryOptions(sendKey)} onChange={voice.setDelivery} label="話し終わったときの扱い" look="toggle" className="queue-mode voice-mode-delivery" />
        </div>
        {!fill && queueToggle && (
          <div className="voice-mode-option-group">
            <span className="voice-mode-option-label">作業中は</span>
            {queueToggle}
          </div>
        )}
        <button
          type="button"
          className="btn voice-mode-speech"
          data-size="sm"
          data-look={voice.speechEnabled ? "outline" : undefined}
          role="switch"
          aria-checked={voice.speechEnabled}
          aria-label="読み上げ"
          data-tip="すべてのチャットの音声モードで、AI の返答を自動で読み上げる設定を切り替えます"
          onClick={() => voice.setSpeechEnabled(!voice.speechEnabled)}
        >
          <SpeechIcon size={14} aria-hidden />
          読み上げ {voice.speechEnabled ? "オン" : "オフ"}
        </button>
      </div>
    </div>
  );
}
