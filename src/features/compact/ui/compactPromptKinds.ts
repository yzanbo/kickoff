import { ListRestart, Shrink, type LucideIcon } from "lucide-react";
import { COMPACT_PROMPT_FIELDS, type CompactPromptKind } from "@shared/chat/prompts";
import type { ChatEventDataOf } from "@shared/chat/chatEvent";
import type { Project } from "@shared/projects/types";
import type { AppSettings } from "@shared/foundation/contract/settings";
import type { SegmentOption } from "@/foundation/ui/kit/Segmented";
import { PROVIDERS, providerCan } from "@shared/ai/providers";
import { PROVIDER_IDS, type ProviderId } from "@shared/settings/types";
import { POST_COMPACT_PROMPT_ITEM_NAMES, PRE_COMPACT_PROMPT_ITEM_NAMES } from "@shared/compact/settingsNames";

/** 種類ごとの見た目と言葉（設定の欄・チャット欄のメーターの詳細・会話のバッジ・読んでいる指示・指示の履歴で同じものを使う。名前は設定の項目の名前と同じ） */
export const COMPACT_PROMPT_KINDS: Record<
  CompactPromptKind,
  {
    label: string;
    icon: LucideIcon;
    /** 会話のバッジ・読んでいる指示のバッジ・吹き出しに付けるクラス（`pre-compact` / `post-compact`。色は UserMessage.css） */
    className: string;
    /** 会話のバッジに乗せたときの説明 */
    sentTitle: string;
    placeholder: string;
    /** いつ送るか（チャット欄のメーターの詳細の 1 行） */
    when: string;
  }
> = {
  pre: {
    label: PRE_COMPACT_PROMPT_ITEM_NAMES.app.label,
    icon: Shrink,
    className: "pre-compact",
    sentTitle: "会話を圧縮する前に、設定の「圧縮前指示」を送りました",
    placeholder: "例: いまの作業の進捗・決めたこと・次にやることを note.md に書き残してください",
    when: "圧縮の前（手で・自動）に送ります。空・オフなら送りません。",
  },
  post: {
    label: POST_COMPACT_PROMPT_ITEM_NAMES.app.label,
    icon: ListRestart,
    className: "post-compact",
    sentTitle: "会話を圧縮したあとに、設定の「圧縮後指示」を送りました（圧縮の間に送った指示は、このあとに伝えます）",
    placeholder: "例: note.md を読み直して、作業の続きを確かめてから進めてください",
    when: "圧縮のあと（手で・自動）、圧縮の間に送った指示より先に送ります。空・オフなら送りません。",
  },
};

/** 自動の圧縮の前にも圧縮前指示を挟める AI の名前（表で auto_pre_compact を持つもの。設定の説明に出す） */
export const AUTO_PRE_COMPACT_LABELS = PROVIDER_IDS.filter((id) => providerCan(id, "auto_pre_compact")).map((id) => PROVIDERS[id].label);

/**
 * いつ送るか（チャット欄のメーターの詳細の 1 行）。圧縮前指示は、自動の圧縮の前に挟めない AI のチャットでは、手で圧縮するときだけ送ることを理由付きで出す
 * （provider はメーターのチャットの AI。送る前のチャットでは null で、どの AI でも同じ 1 行）
 */
export function compactPromptWhen(kind: CompactPromptKind, provider: ProviderId | null): string {
  if (kind !== "pre" || provider === null || providerCan(provider, "auto_pre_compact")) return COMPACT_PROMPT_KINDS[kind].when;
  return `手で圧縮する前に送ります。${PROVIDERS[provider].label} は自動の圧縮の前に指示を挟めないので、自動の圧縮の前には送りません。空・オフなら送りません。`;
}

/** オン / オフの選択肢（設定の欄・チャット欄のメーターの詳細で同じ。オフでも文は残し、送らないだけ） */
export const COMPACT_PROMPT_SWITCH: SegmentOption<"on" | "off">[] = [
  { value: "on", label: "オン", tip: "オン（圧縮のたびに送ります）" },
  { value: "off", label: "オフ", tip: "オフ（書いた文は残したまま、送りません）" },
];

/** 自分の発言の記録が、圧縮前指示・圧縮後指示のどちらか（どちらでもなければ null） */
export function compactKindOf(data: Pick<ChatEventDataOf<"user">, "pre_compact" | "post_compact">): CompactPromptKind | null {
  if (data.pre_compact) return "pre";
  if (data.post_compact) return "post";
  return null;
}

/** 保存してある指示の文と、送るか（projectId なしなら設定のすべてのプロジェクトの指示、番号ならそのプロジェクトの指示。読めていなければ文なし・オン） */
export function savedCompactPrompt(
  kind: CompactPromptKind,
  settings: AppSettings | undefined,
  project: Project | undefined,
  projectId: number | null,
): { text: string | null; enabled: boolean } {
  const { text, enabled } = COMPACT_PROMPT_FIELDS[kind];
  const source = projectId === null ? settings : project;
  return { text: source?.[text] ?? null, enabled: source?.[enabled] ?? true };
}
