// チャットの AI が返答の中に描く図（kickoff_chat の visual_guide・show_visual・update_visual の中身。プロバイダーに依らない）。
// 受け取った中身・発行した visual_id・入力エラーはコア側で chat_events（type: "visual"）に直接保存し、AI にも結果の文を返す
import { randomBytes } from "node:crypto";
import type { ChatEvent } from "@shared/chat/chatEvent";
import { errorMessage } from "@shared/foundation/errors";
import { SHOW_VISUAL_RESULT_MARK, UPDATE_VISUAL_RESULT_MARK, isVisualKind } from "@shared/chat/visualEvent";
import {
  VISUAL_CODE_MAX,
  VISUAL_ERROR_CODE_MAX,
  VISUAL_KINDS,
  VISUAL_LEAD_MAX,
  VISUAL_TITLE_MAX,
  isVisualId,
  visualIdLine,
  type ShowVisualInput,
  type UpdateVisualInput,
  type VisualGuideTopic,
} from "@shared/visuals/aiVisual";
import type { ChatStoreDeps } from "@/features/chat/core/index";
import { visualGuide } from "./visualGuide";

/** 図のツールの中身（AI に返す文。描けなければ理由の文で throw） */
export interface AiVisualTools {
  guide(topics: readonly VisualGuideTopic[]): string;
  show(input: ShowVisualInput): string;
  update(input: UpdateVisualInput): string;
  /** zod の入力検証に失敗した呼び出しを失敗記録へ残し、AI に返すエラー文を返す */
  recordInvalid(tool: "show" | "update", raw: Record<string, unknown>, defaultMessage: string): string;
}

export interface AiVisualOptions {
  /** 作業が中断されたら記録を書かないための signal */
  signal?: AbortSignal;
  /** chat_events に visual イベントを保存した直後に呼ぶ（parent 事後確定の追跡用） */
  onRecorded?: (eventId: number) => void;
}

/** 新しい図の ID（「v-」と英小文字・数字 8 文字） */
function newVisualId(): string {
  const digits = "abcdefghijklmnopqrstuvwxyz0123456789";
  return `v-${[...randomBytes(8)].map((b) => digits[b % digits.length]).join("")}`;
}

/** show_visual / update_visual の入力エラーを確かめる（実行時チェックと zod スキーマ検証失敗の両方で共有する。妥当なら null） */
function visualInputError(tool: "show" | "update", raw: Record<string, unknown>): string | null {
  if (tool === "show") {
    if (typeof raw.kind !== "string" || !isVisualKind(raw.kind)) return `kind は ${VISUAL_KINDS.join(" / ")} のどれかです`;
    if (typeof raw.lead !== "string" || !raw.lead.trim()) return "lead が空です。図の前の文（何の図か・前提）を lead に書いてください";
    if (raw.lead.trim().length > VISUAL_LEAD_MAX) return `lead は ${VISUAL_LEAD_MAX} 文字までです。長い説明は図のあとの本文に書いてください`;
  } else if (typeof raw.visual_id !== "string") {
    return null;
  }
  if (typeof raw.code !== "string" || !raw.code.trim()) return "code が空です。図の中身（SVG・HTML・Mermaid の文）を渡してください";
  if (raw.code.length > VISUAL_CODE_MAX) return `code が長すぎます（${raw.code.length} 文字。${VISUAL_CODE_MAX} 文字まで）。小さく分けて描いてください`;
  if (raw.title !== undefined && typeof raw.title === "string" && raw.title.length > VISUAL_TITLE_MAX) return `title は ${VISUAL_TITLE_MAX} 文字までです`;
  return null;
}

export function createAiVisualTools(store: Pick<ChatStoreDeps, "chats" | "events">, chatId: number, opts: AiVisualOptions = {}): AiVisualTools {
  const canRecord = () => !opts.signal?.aborted && store.chats.get(chatId) !== undefined;
  const save = (event: Extract<ChatEvent, { type: "visual" }>["data"]) => {
    if (!canRecord()) return;
    const saved = store.events.add(chatId, { type: "visual", ...event });
    opts.onRecorded?.(saved.id);
  };
  const recordError = (tool: "show" | "update", raw: Record<string, unknown>, error: string) => {
    const rawCode = typeof raw.code === "string" && raw.code.length > 0 ? raw.code : undefined;
    const truncated = rawCode !== undefined && rawCode.length > VISUAL_ERROR_CODE_MAX;
    const code = rawCode === undefined ? undefined : truncated ? rawCode.slice(0, VISUAL_ERROR_CODE_MAX) : rawCode;
    const title = typeof raw.title === "string" && raw.title.trim() ? raw.title.trim().slice(0, VISUAL_TITLE_MAX) : undefined;
    const visualId = tool === "update" && typeof raw.visual_id === "string" && raw.visual_id.trim() ? raw.visual_id.trim().slice(0, VISUAL_TITLE_MAX) : undefined;
    const kind = tool === "show" && isVisualKind(raw.kind) ? raw.kind : undefined;
    save({
      action: "error",
      tool,
      error,
      ...(visualId ? { visual_id: visualId } : {}),
      ...(kind ? { kind } : {}),
      ...(title ? { title } : {}),
      ...(code !== undefined ? { code } : {}),
      ...(truncated ? { code_truncated: true as const } : {}),
    });
  };

  return {
    guide: (topics) => visualGuide(topics),
    show(input) {
      const raw = input as unknown as Record<string, unknown>;
      const invalid = visualInputError("show", raw);
      if (invalid) {
        recordError("show", raw, invalid);
        throw new Error(invalid);
      }
      if (opts.signal?.aborted) throw new Error("作業を中断したため図を描きませんでした");
      const { kind, code, title, lead } = input;
      const id = newVisualId();
      const trimmedTitle = title?.trim() || undefined;
      save({ action: "show", visual_id: id, kind, code, ...(trimmedTitle ? { title: trimmedTitle } : {}), lead: lead.trim() });
      const name = trimmedTitle ? `「${trimmedTitle}」` : "図";
      return `${name}${SHOW_VISUAL_RESULT_MARK}${visualIdLine(id)}（描き直すときは update_visual にこの visual_id を渡してください。図はもうこの位置に出ているので、返答の本文に visual_id や図の目印（<!-- … --> の HTML のコメント・[図: …] など）を書かないでください）`;
    },
    update(input) {
      const { visual_id, code, title } = input;
      const raw = input as unknown as Record<string, unknown>;
      let existingTitle: string | null = null;
      try {
        const found = isVisualId(visual_id) ? store.events.findVisualTitle(chatId, visual_id) : { exists: false, title: null };
        if (!found.exists) {
          throw new Error(`visual_id「${visual_id}」の図はこのチャットにありません。show_visual が返した visual_id を渡してください（ほかのチャットの図は描き直せません）`);
        }
        existingTitle = found.title;
        const invalid = visualInputError("update", raw);
        if (invalid) throw new Error(invalid);
      } catch (e) {
        recordError("update", raw, errorMessage(e));
        throw e;
      }
      if (opts.signal?.aborted) throw new Error("作業を中断したため図を描き直しませんでした");
      const givenTitle = title?.trim() || undefined;
      const resolvedTitle = givenTitle ?? existingTitle ?? undefined;
      const titleChanged = givenTitle !== undefined && givenTitle !== existingTitle;
      save({
        action: "update",
        visual_id,
        code,
        ...(resolvedTitle ? { title: resolvedTitle } : {}),
        ...(titleChanged ? { title_changed: true as const } : {}),
      });
      return `${UPDATE_VISUAL_RESULT_MARK}${visualIdLine(visual_id)}`;
    },
    recordInvalid(tool, raw, defaultMessage) {
      const message = visualInputError(tool, raw) ?? defaultMessage;
      recordError(tool, raw, message);
      return message;
    },
  };
}
