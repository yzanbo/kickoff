// 大グループの見出しのアイコン（実装とレビュー・設計は 1 件の画面の欄と同じもの）
import { Ban, CircleCheck, FileCheck2, FileText, ListChecks, MessageSquareWarning, PencilRuler, type LucideIcon } from "lucide-react";
import type { TaskPhase } from "@shared/chat/chatTask";

export const PHASE_ICONS: Record<TaskPhase, LucideIcon> = {
  spec: FileText,
  design: PencilRuler,
  impl: ListChecks,
  review: MessageSquareWarning,
  done_checking: FileCheck2,
  done: CircleCheck,
  cancelled: Ban,
};
