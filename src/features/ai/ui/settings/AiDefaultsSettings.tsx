import "./AiDefaultsSettings.css";
import { Fragment } from "react";
import { PROVIDER_IDS, PROVIDER_LABELS, type ChatDefaults, type ProviderId } from "@shared/settings/types";
import { useProviders } from "@/features/ai/ui/stores/providers";
import { providerPickBlock, statusOf } from "@/features/ai/ui/provider/providerChoice";
import { ProviderIcon } from "@/features/ai/ui/provider/ProviderIcon";
import { SettingsMark } from "@/features/settings/ui";
import { CheckField, Field } from "@/foundation/ui/kit/Field";
import { ChatDefaultsFields } from "./ChatDefaultsFields";
import { defaultsCardProviders } from "./chatDefaultsModel";
import { applySettings, useAppSettings } from "@/foundation/ui/settings/appSettings";
import { AI_DEFAULTS_CARD_ITEM_NAMES, EDIT_SCOPE_DEFAULT_ITEM_NAME, NEW_PROJECT_PROVIDER_ITEM_NAME, SANDBOX_DEFAULT_ITEM_NAME } from "@shared/ai/settingsNames";

/** 名前を持つカードの AI か（対応予定の AI のカードは試しに動かすときだけ出るので、名前も目印も持たない） */
const namedCard = (id: ProviderId): id is keyof typeof AI_DEFAULTS_CARD_ITEM_NAMES => id in AI_DEFAULTS_CARD_ITEM_NAMES;

/**
 * 設定: 新しいプロジェクトで使う AI と、AI ごとの新しいチャットの既定（モデル・推論の深さ・権限モード・ファストモード）。
 * Claude Code のほかの AI は、Kickoff のチャットで使えるもの（implemented）だけ出す。変えたらすぐ保存する
 */
export function AiDefaultsSettings() {
  const settings = useAppSettings().data;
  const statuses = useProviders().data;
  if (!settings) return null;
  /** AI の既定を変える（AI ごとの一覧を丸ごと送る） */
  const setDefaults = (provider: ProviderId, next: ChatDefaults) => applySettings({ provider_chat_defaults: { ...settings.provider_chat_defaults, [provider]: next } });
  return (
    <section className="section ai-defaults-settings">
      <div className="ai-defaults-intro">
        <h2>AI の既定</h2>
        <p>新しいプロジェクトとチャットで、はじめに使う AI の設定です。</p>
        <p className="ai-defaults-scope">プロジェクトごとに設定を変えられます。チャット欄での変更は、そのチャットだけに適用されます。</p>
      </div>
      <div className="ai-defaults-project card">
        <div className="ai-defaults-project-copy">
          <h3>新しいプロジェクト</h3>
          <p>新しく作成・取り込みするプロジェクトに適用します。</p>
        </div>
        <div className="form">
          <SettingsMark id={NEW_PROJECT_PROVIDER_ITEM_NAME.id}>
            <Field label={NEW_PROJECT_PROVIDER_ITEM_NAME.label} help="プロジェクトの作成後も、そのプロジェクトの設定から変更できます。">
              <select value={settings.default_provider} onChange={(e) => applySettings({ default_provider: e.target.value as ProviderId })}>
                {PROVIDER_IDS.map((id) => {
                  const blocked = id === settings.default_provider ? null : providerPickBlock(id, statusOf(statuses, id));
                  return (
                    <option key={id} value={id} disabled={blocked !== null}>
                      {PROVIDER_LABELS[id]}
                      {blocked ? `（${blocked}）` : ""}
                    </option>
                  );
                })}
              </select>
            </Field>
          </SettingsMark>
        </div>
      </div>
      <div className="ai-defaults-heading">
        <h3>新しいチャット</h3>
        <p>AI ごとに、チャットを始めるときの設定を決めます。</p>
      </div>
      <div className="ai-defaults-cards">
        {defaultsCardProviders(statuses).map((id) => {
          const card = <ChatDefaultsCard provider={id} value={settings.provider_chat_defaults[id]} onChange={(next) => setDefaults(id, next)} />;
          return namedCard(id) ? (
            <SettingsMark key={id} id={AI_DEFAULTS_CARD_ITEM_NAMES[id].id}>
              {card}
            </SettingsMark>
          ) : (
            <Fragment key={id}>{card}</Fragment>
          );
        })}
      </div>
      <div className="ai-defaults-heading">
        <h3>新しいチャットの制限</h3>
        <p>新しいチャットを作るときの初期値です（Claude Code・Codex・Gemini などの対応 AI に適用）。各チャットの入力欄からも個別に変更できます。既存のチャットは、ここで切り替えても変わりません。共通のチャットでは、どちらもいつも効きます。</p>
      </div>
      <div className="form ai-defaults-card-form">
        <SettingsMark id={SANDBOX_DEFAULT_ITEM_NAME.id}>
          <CheckField
            label={SANDBOX_DEFAULT_ITEM_NAME.label}
            help="オフにすると、AI のコマンドが利用者の権限で作業場所の外にも書ける可能性があります。計画モードと『AI で整える』では専用の制限を維持します。macOS や AI の設定による制限は別に残ることがあります。"
            checked={settings.sandbox_enabled_by_default}
            onChange={(on) => applySettings({ sandbox_enabled_by_default: on })}
          />
        </SettingsMark>
        <SettingsMark id={EDIT_SCOPE_DEFAULT_ITEM_NAME.id}>
          <CheckField
            label={EDIT_SCOPE_DEFAULT_ITEM_NAME.label}
            help="オフにすると、Kickoff の編集先を確認する守りを外します。サンドボックスがオンなら、コマンド経由の変更にはその制限が残ります。参照資料などを守るファイル編集ツールの制限は別に残りますが、サンドボックスをオフにしたコマンドには及ばない場合があります。"
            checked={settings.edit_scope_enabled_by_default}
            onChange={(on) => applySettings({ edit_scope_enabled_by_default: on })}
          />
        </SettingsMark>
        <p className="muted small">オフにした制限はチャットの入力欄に表示し、入力欄の「制限」から個別に切り替えられます。Auto mode などの承認の設定は別です。サンドボックスをオフにする設定に未対応の AI では、守りを外して実行せずに知らせます。</p>
      </div>
    </section>
  );
}

/** 「新しいチャット」の AI ごとのカード（見出しは AI の名前。名前を持つカードの名前も同じ AI の名前から作る） */
function ChatDefaultsCard({ provider, value, onChange }: { provider: ProviderId; value: ChatDefaults; onChange: (next: ChatDefaults) => void }) {
  return (
    <section className="ai-defaults-card card" aria-labelledby={`ai-defaults-${provider}-title`}>
      <div className="ai-defaults-card-head">
        <span className="ai-defaults-card-icon"><ProviderIcon provider={provider} size={18} /></span>
        <div><h3 id={`ai-defaults-${provider}-title`}>{PROVIDER_LABELS[provider]}</h3><p>{PROVIDER_LABELS[provider]} のチャットに適用</p></div>
      </div>
      <div className="form ai-defaults-card-form">
        <ChatDefaultsFields provider={provider} value={value} onChange={onChange} />
      </div>
    </section>
  );
}
