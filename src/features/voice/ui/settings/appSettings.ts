// voice がアプリの設定に出す節: 音声入力
import { Mic } from "lucide-react";
import type { SettingsSectionDef } from "@/features/settings/ui";
import { VoiceSettings } from "./VoiceSettings";
import { VOICE_SECTION_NAME } from "@shared/voice/settingsNames";

export const voiceSection: SettingsSectionDef = { ...VOICE_SECTION_NAME, icon: Mic, order: 110, Component: VoiceSettings };
