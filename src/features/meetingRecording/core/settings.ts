// 会議の録音の設定の PUT の zod（表は @shared/meetingRecording/settings）
import { z } from "zod";
import { defineSettingSchemas } from "@/foundation/core/settings/defineSettingSchemas";
import { WHISPER_MODEL_IDS } from "@shared/voice/models";
import { meetingRecordingSettings } from "@shared/meetingRecording/settings";
import { MEETING_RECORDING_LANGUAGES, MEETING_RECORDING_METHODS } from "@shared/meetingRecording/types";

const projectId = z.number().int().positive();

export const meetingRecordingSettingSchemas = defineSettingSchemas(meetingRecordingSettings, {
  meeting_recording_method: z.enum(MEETING_RECORDING_METHODS),
  meeting_recording_language: z.enum(MEETING_RECORDING_LANGUAGES),
  meeting_recording_model: z.enum(WHISPER_MODEL_IDS),
  meeting_recording_last_place: z
    .discriminatedUnion("kind", [z.object({ kind: z.enum(["notes", "hidden"]), project_id: projectId }), z.object({ kind: z.literal("common") })])
    .nullable(),
  meeting_recording_last_source: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("none") }),
      z.object({ kind: z.literal("all") }),
      z.object({ kind: z.literal("app"), bundle_id: z.string().trim().min(1).max(300), name: z.string().trim().min(1).max(200) }),
    ])
    .nullable(),
  // Electron の accelerator（Command+Shift+R など）。形の確かめは登録するとき（登録できなければ知らせる）
  meeting_recording_hotkey: z.string().trim().min(1).max(100).nullable(),
});
