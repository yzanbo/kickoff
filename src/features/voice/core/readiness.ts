import type { AppSettings } from "@shared/foundation/contract/settings";
import { findWhisperModel } from "@shared/voice/models";
import { macosUnreadyReason, type MacosSpeech } from "./macos";
import { INSTALL_HINT, type VoiceTools } from "./tools";

/** 準備の確かめに使う値 */
export interface ReadinessInput {
  settings: Pick<AppSettings, "voice_enabled" | "voice_provider" | "voice_model">;
  tools: VoiceTools;
  /** 選んでいるモデルを落としてあるか */
  modelDownloaded: boolean;
  keySaved: boolean;
  /** macOS の音声認識の様子（方法が macos のときに見る） */
  macos: MacosSpeech;
}

/** いまの設定で文字起こしできないときの理由（できるなら null） */
export function voiceUnreadyReason({ settings, tools, modelDownloaded, keySaved, macos }: ReadinessInput): string | null {
  if (!settings.voice_enabled) return "音声入力がオフです。設定の「音声入力」でオンにしてください。";
  if (settings.voice_provider === "openai") {
    return keySaved ? null : "OpenAI の API キーがありません。設定の「音声入力」で保存してください。";
  }
  return macUnreadyReason({ method: settings.voice_provider, model: settings.voice_model, tools, modelDownloaded, macos });
}

/** この Mac の中の方法（whisper-cli・macOS の音声認識）で起こせないときの理由（起こせるなら null。音声入力と会議の録音が同じ確かめを使う） */
export function macUnreadyReason(input: { method: "local" | "macos"; model: string; tools: VoiceTools; modelDownloaded: boolean; macos: MacosSpeech }): string | null {
  if (input.method === "macos") return macosUnreadyReason(input.macos);
  const missing = [!input.tools.whisper && "whisper-cli", !input.tools.ffmpeg && "ffmpeg"].filter(Boolean);
  if (missing.length > 0) return `${missing.join(" と ")} が見つかりません。${INSTALL_HINT}`;
  const model = findWhisperModel(input.model);
  if (!model) return "文字起こしのモデルを選んでください。";
  if (!input.modelDownloaded) return `文字起こしのモデル（${model.label}）をダウンロードしてください。`;
  return null;
}
