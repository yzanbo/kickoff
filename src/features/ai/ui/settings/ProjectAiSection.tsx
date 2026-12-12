import "./ProjectAiSection.css";
import { Check } from "lucide-react";
import type { ProviderStatus } from "@shared/ai/types";
import { PROVIDERS } from "@shared/ai/providers";
import { isCommonProject, projectOwnerLabel } from "@shared/projects/kinds";
import { PROVIDER_IDS, type ProviderId } from "@shared/settings/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { accountLine } from "@/features/ai/ui/usage/usage";
import { useProviders } from "@/features/ai/ui/stores/providers";
import { ProviderIcon } from "@/features/ai/ui/provider/ProviderIcon";
import { statusOf } from "@/features/ai/ui/provider/providerChoice";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { StatusDot, type StatusTone } from "@/foundation/ui/kit/StatusDot";
import { useEditedProject, projectsApi } from "@/features/projects/ui";
import { useAppSettings } from "@/foundation/ui/settings/appSettings";
import { ProjectAiDefaults } from "./ProjectAiDefaults";
import { PLANNED_BADGE, usePlannedProviders } from "@/features/ai/ui/provider/plannedProviders";
import { SettingsMark } from "@/features/settings/ui";
import { PROJECT_AI_DEFAULTS_ITEM_NAME, PROJECT_PROVIDER_ITEM_NAME } from "@shared/ai/settingsNames";

/** プロジェクトの設定の「AI」: どの AI を使うか（カード）と、その AI の既定 */
export function ProjectAiSection() {
  const project = useEditedProject();
  const app = useAppSettings().data;
  const providers = useProviders();
  const planned = usePlannedProviders();
  const { error, guard } = useAction();
  const choose = (id: ProviderId) => guard(() => projectsApi.updateProject(project.id, { provider: id }));
  // 共通の設定では、共通のチャットの既定として説明する
  const owner = projectOwnerLabel(isCommonProject(project));

  return (
    <section className="section">
      <h2>AI</h2>
      <p className="muted small">{owner}のチャットで初めに使う AI です（新しいチャットごとに選び直せます）。どれも Mac にインストールした CLI のログインをそのまま使います（API キーで動かすときは設定の「接続」）。</p>
      <SettingsMark id={PROJECT_PROVIDER_ITEM_NAME.id}>
        <div className="provider-cards" role="radiogroup" aria-label={PROJECT_PROVIDER_ITEM_NAME.label}>
          {PROVIDER_IDS.map((id) => (
            <ProviderCard
              key={id}
              id={id}
              status={statusOf(providers.data, id)}
              selected={project.provider === id}
              onSelect={() => void choose(id)}
            />
          ))}
        </div>
      </SettingsMark>
      {planned.note && <p className="muted small">{planned.note}対応するまでは選べません。</p>}
      <ErrorText message={error} />
      {providers.data?.find((p) => p.id === project.provider)?.implemented !== false ? (
        <SettingsMark id={PROJECT_AI_DEFAULTS_ITEM_NAME.id}>
          <ProjectAiDefaults projectId={project.id} owner={owner} provider={project.provider} app={app} />
        </SettingsMark>
      ) : (
        <p className="muted small">この AI の既定の設定は、対応したときにここで選べるようになります。</p>
      )}
    </section>
  );
}

function ProviderCard({
  id,
  status,
  selected,
  onSelect,
}: {
  id: ProviderId;
  status: ProviderStatus | undefined;
  selected: boolean;
  onSelect: () => void;
}) {
  const ready = status?.implemented && status.installed && status.logged_in;
  const state: { tone: StatusTone; text: string } = !status
    ? { tone: "pending", text: "確認中…" }
    : !status.implemented
      ? { tone: "na", text: status.installed ? "CLI はインストール済み" : "CLI 未インストール" }
      : !status.installed
        ? { tone: "ng", text: "CLI が見つかりません" }
        : status.logged_in
          ? { tone: "ok", text: "ログイン済み" }
          : { tone: "ng", text: `未ログイン（${PROVIDERS[id].cli} でログイン）` };
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      className={`provider-card ${selected ? "selected" : ""}`}
      disabled={!status?.implemented}
      title={status?.detail}
      onClick={onSelect}
    >
      <span className="provider-card-head">
        <span className={`provider-icon provider-${id}`}>
          <ProviderIcon provider={id} size={20} />
        </span>
        <span className="provider-name">{status?.label ?? id}</span>
        {selected && <Check size={16} className="provider-check" aria-label="使用中" />}
        {status && !status.implemented && <span className="badge">{PLANNED_BADGE}</span>}
      </span>
      <span className="provider-state">
        <StatusDot tone={state.tone} />
        {state.text}
      </span>
      {ready && (status.account || status.plan) && (
        <span className="provider-account muted">{accountLine(status)}</span>
      )}
    </button>
  );
}
