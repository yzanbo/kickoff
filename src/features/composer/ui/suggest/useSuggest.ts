import { useContext, useMemo, useState, type KeyboardEvent, type RefObject } from "react";
import type { SlashCommandOption } from "@shared/ai/types";
import type { GitTarget } from "@/foundation/ui/api/workdir";
import { matchKeyOf } from "@/foundation/ui/commands";
import { pickerKeys } from "@/foundation/ui/kit/keys";
import { rovingStep, stepIndex } from "@/foundation/ui/kit/list/roving";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { listWorkplaceFiles } from "@/foundation/ui/workplace/workplaceFiles";
import { useKeyedStore } from "@/foundation/ui/store/useStore";
import { composerKeys } from "@/features/composer/ui/keys";
import { spliceText } from "@shared/composer/spliceText";
import { findTrigger, matchCommands, matchFiles } from "./suggestMatch";
import { ChatProviderContext, useFeatureBlock, providersApi } from "@/features/ai/ui";
import type { ProviderId } from "@shared/settings/types";

export type SuggestItem =
  | { kind: "slash"; key: string; command: SlashCommandOption }
  | { kind: "file"; key: string; path: string };

/** 取り直すまでの間隔（ファイルは増えたり減ったりするので、しばらくしたら取り直す） */
const MAX_AGE_MS = 60_000;

/** 作業場所の key（プロジェクトの番号と、ワークツリーのフォルダ。本体は空）と、key からの作業場所 */
const keyOf = (target: GitTarget) => (typeof target === "number" ? `${target}\n` : `${target.projectId}\n${target.worktree ?? ""}`);
function targetOf(key: string): GitTarget {
  const [projectId, worktree] = key.split("\n");
  return { projectId: Number(projectId), worktree: worktree || undefined };
}
/** コマンドの一覧の key（AI と作業場所。コマンドは AI ごとに違う） */
const commandsKeyOf = (provider: ProviderId, targetKey: string) => `${provider}\n${targetKey}`;
function commandsTargetOf(key: string): { provider: ProviderId; target: GitTarget } {
  const cut = key.indexOf("\n");
  return { provider: key.slice(0, cut) as ProviderId, target: targetOf(key.slice(cut + 1)) };
}

/** 取りに行ったコマンドの一覧の key（プロジェクトごとに取り直すため。refreshSlashCommands） */
const commandKeys = new Set<string>();

// AI と作業場所ごとのコマンドと、作業場所ごとのファイルの一覧（チャット欄がいくつあっても、取りに行くのは 1 回。しばらくしたら取り直す）
const commandsStore = createKeyedStore<string, SlashCommandOption[]>({
  load: (key) => {
    commandKeys.add(key);
    const { provider, target } = commandsTargetOf(key);
    return providersApi.slashCommands(target, provider);
  },
  maxAge: MAX_AGE_MS,
});
const filesStore = createKeyedStore<string, string[]>({ load: async (key) => (await listWorkplaceFiles(targetOf(key))).files, maxAge: MAX_AGE_MS });

/** そのプロジェクトの / のコマンドの一覧を、次に使うときに取り直す（コアが作業場所の設定を読むかを変えたとき。プロジェクトの信頼が呼ぶ） */
export function refreshSlashCommands(projectId: number): void {
  for (const key of commandKeys) {
    const { target } = commandsTargetOf(key);
    if ((typeof target === "number" ? target : target.projectId) === projectId) commandsStore.invalidate(key);
  }
}

/**
 * チャット欄の / と @ の候補（Claude Code の VS Code 拡張と同じ）。
 * / は文の先頭で打ったとき、作業場所で使えるコマンド（スキルを含む）を出す。@ はどこでも、作業場所のファイルを出す。
 * 候補の一覧のキー（pickerKeys の次・前。既定 ↑↓）で選び、候補を入れるキー（composer.acceptSuggestion。既定 Enter・Tab）で入れる。
 * 候補を閉じるキー（composer.closeSuggestions。既定 Esc）で閉じる。target がなければ出さない（paused の間も出さない）
 */
export function useSuggest({
  target,
  text,
  setText,
  textareaRef,
  paused = false,
}: {
  target: GitTarget | undefined;
  text: string;
  setText: (text: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  /** 候補を出さない間（呼び出した前の発言を出している間。発言を呼び出すキーを候補に取られないように） */
  paused?: boolean;
}) {
  const [caret, setCaret] = useState(text.length);
  const [index, setIndex] = useState(0);
  // 閉じるキーで閉じた候補（同じ場所で打ち続けている間は出さない）
  const [dismissed, setDismissed] = useState<number | null>(null);

  const trigger = target ? findTrigger(text, caret) : null;
  // 打つたびに、先頭の候補を選び直す
  const triggerKey = trigger && `${trigger.kind}\n${trigger.query}`;
  const [indexFor, setIndexFor] = useState(triggerKey);
  if (indexFor !== triggerKey) {
    setIndexFor(triggerKey);
    setIndex(0);
  }
  // 別の場所で打ち始めたら、閉じた候補をまた出す
  if (dismissed !== null && trigger?.start !== dismissed) setDismissed(null);
  const open = !paused && trigger !== null && dismissed !== trigger.start;
  const targetKey = target === undefined ? "" : keyOf(target);

  // 候補を出すときに、はじめて一覧を取ってくる（出している間は読み込みを頼む。取れなければ候補なし）
  // 一覧はそのチャットの AI のもの（プロジェクトの既定の AI と違うことがある）。その AI に / のコマンドがなければ取りに行かない
  const provider = useContext(ChatProviderContext);
  const commandsBlocked = useFeatureBlock("commands") !== null;
  const commandsState = useKeyedStore(commandsStore, targetKey && trigger?.kind === "slash" && !commandsBlocked ? commandsKeyOf(provider, targetKey) : undefined, { active: open });
  const filesState = useKeyedStore(filesStore, targetKey && trigger?.kind === "file" ? targetKey : undefined, { active: open });
  const commands = commandsState.data;
  const files = filesState.data;

  // 候補は打った種類と文だけで決める（trigger は打つたびに新しい物なので、中の値で作り直す）
  const triggerKind = trigger?.kind;
  const triggerQuery = trigger?.query;
  const items: SuggestItem[] = useMemo(() => {
    if (!open || triggerKind === undefined || triggerQuery === undefined) return [];
    if (triggerKind === "slash") return matchCommands(commands ?? [], triggerQuery).map((command) => ({ kind: "slash", key: command.name, command }));
    return matchFiles(files ?? [], triggerQuery).map((path) => ({ kind: "file", key: path, path }));
  }, [open, triggerKind, triggerQuery, commands, files]);
  const shown = trigger?.kind === "slash" ? commandsState : filesState;
  const loading = open && !shown.loaded && shown.error === undefined;

  /** 候補を入れる（/ や @ から打った分を置き換え、後ろに空白を足す） */
  const accept = (item: SuggestItem) => {
    if (!trigger) return;
    const insert = item.kind === "slash" ? `/${item.command.name} ` : `@${item.path} `;
    const next = spliceText(text, { start: trigger.start, end: caret }, insert);
    setText(next.text);
    setCaret(next.caret);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      el?.focus();
      el?.setSelectionRange(next.caret, next.caret);
    });
  };

  /** 候補を出している間のキー操作。扱ったら true（送信などはしない。日本語入力の変換中のキーは matchKeyOf が合わせない） */
  const handleKey = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open) return false;
    if (matchKeyOf(e, composerKeys.closeSuggestions)) {
      // パネルを閉じるキーに渡さない
      e.preventDefault();
      e.stopPropagation();
      setDismissed(trigger.start);
      return true;
    }
    if (items.length === 0) return false;
    const step = rovingStep(e, pickerKeys);
    if (step !== null) {
      e.preventDefault();
      setIndex((i) => stepIndex(i, step, items.length));
      return true;
    }
    // 候補を入れるキー（既定は修飾キーなしの Enter・Tab。⇧Tab の権限モードの切り替え・⌘Enter・⌘⇧Enter の送るには渡す）
    if (matchKeyOf(e, composerKeys.acceptSuggestion)) {
      e.preventDefault();
      accept(items[Math.min(index, items.length - 1)]);
      return true;
    }
    return false;
  };

  return {
    open,
    kind: trigger?.kind,
    query: trigger?.query ?? "",
    items,
    index,
    loading,
    setIndex,
    accept,
    handleKey,
    /** テキスト欄のカーソルが動いたとき */
    onCaret: (pos: number) => setCaret(pos),
  };
}

export type SuggestController = ReturnType<typeof useSuggest>;
