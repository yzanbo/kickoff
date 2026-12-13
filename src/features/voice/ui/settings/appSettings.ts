// voice がアプリの設定に出す節: 音声入力（と、節が自分で描く項目）
import { Mic } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { VoiceSettings } from "./VoiceSettings";
import { VOICE_DRAWN_ITEMS, VOICE_SECTION_NAME } from "@shared/voice/settingsNames";

export const voiceSection: SettingsSectionDef = { ...VOICE_SECTION_NAME, icon: Mic, order: 110, Component: VoiceSettings };
export const voiceItems = drawnSettingsItems(VOICE_DRAWN_ITEMS);
