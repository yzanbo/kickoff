// 圧縮の設定の PUT の zod（表は @shared/compact/settings）
import { z } from "zod";
import { defineSettingSchemas } from "@/foundation/core/settings/defineSettingSchemas";
import { compactPrompt } from "@/features/projects/core/index";
import { compactSettings } from "@shared/compact/settings";

export const compactSettingSchemas = defineSettingSchemas(compactSettings, {
  // すべてのプロジェクトの圧縮前指示（null ならなし）
  pre_compact_prompt: compactPrompt,
  post_compact_prompt: compactPrompt,
  // すべてのプロジェクトの圧縮前指示・圧縮後指示を送るか（オフでも文は残す）
  pre_compact_enabled: z.boolean(),
  post_compact_enabled: z.boolean(),
});
