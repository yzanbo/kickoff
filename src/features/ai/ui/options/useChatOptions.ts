// チャット欄の選択（モデル・推論の深さ・権限モード・ファストモード・ultracode と規模・送る前のチャットの自動圧縮の上限）の状態と操作。決まりは chatOptionsRules.ts
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { resolveChatOptions } from "@shared/ai/chatOptions";
import type { EffortDefault } from "@shared/ai/types";
import { providerCan } from "@shared/ai/providers";
import { CHAT_ONLY_INITIAL, type ChatOptions, type EffortLevel, type PermissionMode, type ProviderId, type WorkflowSize } from "@shared/settings/types";
import { providersApi } from "@/features/ai/ui/api/providers";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { useKeyedStore } from "@/foundation/ui/store/useStore";
import { useProjects } from "@/features/projects/ui";
import { NO_MODELS, useModelsState } from "@/features/ai/ui/stores/providers";
import { useProjectAiDefaults } from "@/features/ai/ui/stores/projectAiDefaults";
import { useAppSettings } from "@/foundation/ui/settings/appSettings";
import { initialChatOptions, nextChatOptions, nextChatStart, type DefaultedFor, type ReceivedChatOptions } from "./chatOptionsRules";
import { modelPlaceKey, modelPlaceOf, type ModelPlace } from "./modelPlace";
import { effectiveFastMode, fastSupportOf } from "@shared/ai/models";
import { effectiveUltracode, ultracodeSupportOf } from "@shared/ai/ultracode";

/** 既定の深さを取り直すまでの間（Claude Code の設定を書き換えたら、しばらくして直る） */
const EFFORT_DEFAULT_MAX_AGE_MS = 60_000;

/**
 * 深さを指定しないときに使われる深さ（プロジェクト・モデル・作業場所ごと。チャット欄がいくつあっても、取りに行くのは key ごとに 1 回。
 * 描いたときの effect で取ると、隠したタブを表に戻すたびに同じ値を取り直す）
 */
const effortDefaults = createKeyedStore<string, EffortDefault>({
  load: (key) => {
    const { projectId, model, worktree } = modelPlaceOf(key);
    return providersApi.effortDefault(projectId, model, worktree);
  },
  maxAge: EFFORT_DEFAULT_MAX_AGE_MS,
});

/** チャットの選択の初めの値（チャットの設定から。なければ何も指定しない） */
const pickedFrom = (initial: ChatOptions | undefined): ChatOptions => ({
  model: initial?.model ?? null,
  effort: initial?.effort ?? null,
  permission_mode: initial?.permission_mode ?? "default",
  fast_mode: initial?.fast_mode ?? false,
  ultracode: initial?.ultracode ?? CHAT_ONLY_INITIAL.ultracode,
  workflow_size: initial?.workflow_size ?? CHAT_ONLY_INITIAL.workflow_size,
  auto_compact_tokens: initial?.auto_compact_tokens ?? null,
});

export interface ChatOptionsInput {
  /** 既存のチャットの選択（渡すとそこから始め、既定は当てない。別のプロジェクトへ移しても、チャットの選択のまま） */
  initial?: ChatOptions;
  projectId?: number;
  /** 作業場所（既定の深さを読む。本体は省く） */
  worktree?: string;
  /** そのチャットの AI（モデルの一覧をその AI から読む。省けばプロジェクトの AI） */
  provider?: ProviderId;
  /** 送って取りやめた新しいチャットの、前の選択（ここから始め、既定は当てない。AI を替えたら、ふつうの新しいチャットと同じく当て直す） */
  restored?: { provider: ProviderId; options: ChatOptions };
}

/**
 * チャット欄で選ぶモデル・推論の深さ・権限モード・ファストモード・ultracode と規模。
 * 新しいチャットはプロジェクトの既定（なければ設定画面の既定）から始まり、ここでの変更はそのチャットだけに効く。
 * 新しいチャットでプロジェクトを替えたら（全プロジェクトのボード）、そのプロジェクトの既定に当て直す。AI を替えたら、モデル・推論の深さ・自動圧縮の上限をその AI の既定に当て直す
 * （前の AI のモデルの名前を残すと、その AI に知らない名前を渡す）。選択は描くたびに fitChatOptions でモデルに合わせる（外したものは戻さない）。
 */
export function useChatOptions({ initial, projectId, worktree, provider: providerArg, restored }: ChatOptionsInput) {
  const settings = useAppSettings().data;
  const { projectsById, loaded: projectsLoaded } = useProjects();
  const project = projectId === undefined ? undefined : projectsById.get(projectId);
  // プロジェクトの AI ごとの既定（新しいチャットだけが読む。既存のチャットはチャットの選択から始める）
  const { data: projectDefaults, loaded: projectDefaultsLoaded } = useProjectAiDefaults(initial ? undefined : projectId);
  const provider: ProviderId = providerArg ?? project?.provider ?? "claude";
  // モデルの一覧（AI ごとにアプリ全体で 1 回だけ取る）
  const modelState = useModelsState(provider);
  const models = modelState.data ?? NO_MODELS;
  const [picked, setPicked] = useState<ChatOptions>(() => pickedFrom(initial ?? restored?.options));
  // 既存のチャットで AI または前回 initial の作業ごとの項目（sameChatOptions）が変わったら追従する。
  // 無関係な再描画や SSE 更新では編集中の未送信選択を消さない
  const [synced, setSynced] = useState<ReceivedChatOptions | null>(() => (initial ? { provider, options: pickedFrom(initial) } : null));
  // 一覧にないモデルはその AI の既定のモデルに、選んだモデルが対応していない深さ・Auto mode・ファストモードは外す（描く中で直す。同じなら同じ物）。
  // 追従する値も合わせてから 1 回で選択にする（決まりは nextChatOptions）
  const next = nextChatOptions(picked, synced, initial ? { provider, options: pickedFrom(initial) } : null, models, provider);
  if (next.received) setSynced(next.received);
  if (next.picked !== picked) setPicked(next.picked);
  const { model, effort, permission_mode: permission, fast_mode: fastMode, ultracode, workflow_size: workflowSize } = next.picked;

  // 新しいチャットは、設定とプロジェクト（と AI ごとの既定）が届いたら、その既定から始める（どれも店から）。既定を当てたプロジェクトと AI を覚え、替わったら当て直す
  const [fresh] = useState(!initial);
  const defaultedFor = useRef<DefaultedFor | null>(restored ? { target: projectId ?? "app", provider: restored.provider } : null);
  // 選んでいる値が変わっても当て直さない（プロジェクト・AI・既定が届いたときだけ）
  const applyDefaults = useEffectEvent(() => {
    if (!fresh || !settings || (projectId !== undefined && (!projectsLoaded || !projectDefaultsLoaded))) return;
    const target: DefaultedFor = { target: projectId ?? "app", provider };
    const next = initialChatOptions(picked, resolveChatOptions(settings, provider, projectDefaults), defaultedFor.current, target);
    if (!next) return;
    defaultedFor.current = target;
    setPicked(next);
  });
  useEffect(() => {
    applyDefaults();
  }, [settings, projectId, projectsLoaded, project, projectDefaults, provider]);

  const current = models.find((m) => m.value === model);
  const fastSupport = fastSupportOf(current, modelState.loading, provider);

  // 深さを指定しないとき（既定）に、実際に使われる深さ（Claude Code の設定から。モデルを変えたら取り直す。既定の深さを読めない AI は読まない）
  const modelId = current?.resolved_model ?? model;
  const modelPlace: ModelPlace | null = projectId === undefined ? null : { projectId, model: modelId, worktree };
  const effortDefault = useKeyedStore(effortDefaults, modelPlace && providerCan(provider, "effort_default") ? modelPlaceKey(modelPlace) : undefined).data;
  const ultracodeSupport = ultracodeSupportOf(provider, models, model);

  // 推論の深さの null は「指定しない」（モデルの既定に任せる）。ファストモードは対応が分からない間、希望を消さず実行にも渡さない
  const shownFastMode = effectiveFastMode(fastSupport, fastMode);
  const options: ChatOptions = { model, effort, permission_mode: permission, fast_mode: shownFastMode, ultracode, workflow_size: workflowSize, auto_compact_tokens: next.picked.auto_compact_tokens };
  return {
    provider,
    models,
    current,
    model,
    setModel: (value: string | null) => setPicked((p) => ({ ...p, model: value })),
    effort,
    setEffort: (value: EffortLevel | null) => setPicked((p) => ({ ...p, effort: value })),
    permission,
    setPermission: (value: PermissionMode) => setPicked((p) => ({ ...p, permission_mode: value })),
    fastMode: shownFastMode,
    fastSupport,
    setFastMode: (value: boolean) => setPicked((p) => ({ ...p, fast_mode: value })),
    /** 選んだ値（対応していないモデルでもオンのまま残る） */
    ultracode,
    ultracodeSupport,
    /** 実際に効かせるか（表示に使う） */
    ultracodeOn: effectiveUltracode(ultracodeSupport, ultracode),
    setUltracode: (value: boolean) => setPicked((p) => ({ ...p, ultracode: value })),
    workflowSize,
    setWorkflowSize: (value: WorkflowSize | null) => setPicked((p) => ({ ...p, workflow_size: value })),
    /** 新しいチャットを作ったあとも残る欄で、次のチャットの選択にする */
    startNextChat: () => setPicked(nextChatStart),
    /** Claude Code の設定を聞く先（プロジェクトが決まっていなければ null） */
    modelPlace,
    /** 送る前のチャットの自動圧縮の上限を変える（既存のチャットはメーターがすぐ保存するので使わない） */
    setAutoCompactTokens: (value: number | null) => setPicked((p) => ({ ...p, auto_compact_tokens: value })),
    effortDefault,
    options,
  };
}

export type ChatOptionsState = ReturnType<typeof useChatOptions>;
