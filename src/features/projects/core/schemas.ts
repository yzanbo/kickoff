// プロジェクトのルートの zod の形（名前・アイデア・圧縮前と圧縮後の指示）
import { z } from "zod";
import { COMPACT_PROMPT_MAX } from "@shared/projects/types";

/** プロジェクトの名前（作成・取り込み・編集で同じ）と、新しいプロジェクトのアイデア（README に書くだけ。空は null にそろえる） */
export const projectName = z.string().trim().min(1).max(100);
export const projectIdea = z
  .string()
  .max(10_000)
  .nullable()
  .transform((s) => s || null);

/** 圧縮前指示・圧縮後指示（設定の共通の指示・プロジェクトの指示。空にするのは null） */
export const compactPrompt = z.string().trim().min(1).max(COMPACT_PROMPT_MAX).nullable();
