// voice がアプリの設定に出す節: 音声入力（と、節が自分で描く項目）
import { Mic } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { VoiceSettings } from "./VoiceSettings";
import {
  VOICE_ENABLED_ITEM_NAME,
  VOICE_LANGUAGE_ITEM_NAME,
  VOICE_LOCAL_SETUP_ITEM_NAME,
  VOICE_MACOS_SETUP_ITEM_NAME,
  VOICE_OPENAI_SETUP_ITEM_NAME,
  VOICE_PROVIDER_ITEM_NAME,
  VOICE_SECTION_NAME,
  VOICE_SPEECH_ITEM_NAME,
} from "@shared/voice/settingsNames";

export const voiceSection: SettingsSectionDef = { ...VOICE_SECTION_NAME, icon: Mic, order: 110, Component: VoiceSettings };
export const voiceItems = drawnSettingsItems([
  VOICE_ENABLED_ITEM_NAME,
  VOICE_PROVIDER_ITEM_NAME,
  VOICE_LANGUAGE_ITEM_NAME,
  VOICE_LOCAL_SETUP_ITEM_NAME,
  VOICE_MACOS_SETUP_ITEM_NAME,
  VOICE_OPENAI_SETUP_ITEM_NAME,
  VOICE_SPEECH_ITEM_NAME,
]);
