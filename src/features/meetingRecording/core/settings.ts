// 会議の録音の設定の PUT の zod（表は @shared/meetingRecording/settings）。置き場所と録る音の形は、録り始めるルートも同じものを使う
import { z } from "zod";
import { defineSettingSchemas } from "@/foundation/core/settings/defineSettingSchemas";
import { WHISPER_MODEL_IDS } from "@shared/voice/models";
import { meetingRecordingSettings } from "@shared/meetingRecording/settings";
import { MEETING_RECORDING_LANGUAGES, MEETING_RECORDING_METHODS } from "@shared/meetingRecording/types";

const projectId = z.number().int().positive();

/** 録音の置き場所（MeetingRecordingPlace） */
export const meetingRecordingPlaceSchema = z.discriminatedUnion("kind", [z.object({ kind: z.enum(["notes", "hidden"]), project_id: projectId }), z.object({ kind: z.literal("common") })]);

/** 録る音（MeetingRecordingSource） */
export const meetingRecordingSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("all") }),
  z.object({ kind: z.literal("app"), bundle_id: z.string().trim().min(1).max(300), name: z.string().trim().min(1).max(200) }),
]);

export const meetingRecordingSettingSchemas = defineSettingSchemas(meetingRecordingSettings, {
  meeting_recording_method: z.enum(MEETING_RECORDING_METHODS),
  meeting_recording_language: z.enum(MEETING_RECORDING_LANGUAGES),
  meeting_recording_model: z.enum(WHISPER_MODEL_IDS),
  meeting_recording_last_place: meetingRecordingPlaceSchema.nullable(),
  meeting_recording_last_source: meetingRecordingSourceSchema.nullable(),
  // Electron の accelerator（Command+Shift+R など）。形の確かめは登録するとき（登録できなければ知らせる）
  meeting_recording_hotkey: z.string().trim().min(1).max(100).nullable(),
});
