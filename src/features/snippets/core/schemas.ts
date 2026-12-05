// 定型文の本文の形（zod）。取り決め（@shared/snippets/contract.ts）の本文と同じ形かは implement が型で確かめる
import { z } from "zod";
import { SNIPPET_LABEL_MAX, SNIPPET_SCOPE_MAX, SNIPPET_TEXT_MAX } from "@shared/snippets/types";
import { MAX_TAG_LENGTH } from "@shared/projects/tags";
import { isScopeEmpty, normalizeScope } from "@shared/snippets/snippets";

/** 名前（前後の空白を削り、空なら null = 本文の 1 行目を見せる） */
const label = z
  .string()
  .trim()
  .max(SNIPPET_LABEL_MAX)
  .nullable()
  .transform((v) => v || null);
/** 本文（空白だけは不可。前後の改行・空白も入れたとおりに残す） */
const text = z
  .string()
  .max(SNIPPET_TEXT_MAX)
  .refine((v) => v.trim() !== "", "本文を入れてください");
/** 範囲（そろえてから、すべてのプロジェクトでも選んだものでもない = 空は断る。プロジェクトがあるかはルートが確かめる） */
const scope = z
  .object({
    all_projects: z.boolean(),
    project_ids: z.array(z.number().int().positive()).max(SNIPPET_SCOPE_MAX),
    tags: z.array(z.string().max(MAX_TAG_LENGTH)).max(SNIPPET_SCOPE_MAX),
  })
  .transform(normalizeScope)
  .refine((s) => !isScopeEmpty(s), "プロジェクトかタグを 1 つ以上選んでください");

export const newSnippetSchema = z.object({ scope, label, text });
export const snippetPatchSchema = z.object({ scope: scope.optional(), label: label.optional(), text: text.optional() });
export const snippetOrderSchema = z.object({ ids: z.array(z.number().int()) });
