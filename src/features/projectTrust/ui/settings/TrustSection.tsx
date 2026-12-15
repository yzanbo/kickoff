import "./TrustSection.css";
import { foundSummary } from "@shared/projectTrust/found";
import { MCP_ANSWER_LABELS, MCP_ANSWERS, type McpAnswer } from "@shared/projectTrust/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Field } from "@/foundation/ui/kit/Field";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { cx } from "@/foundation/ui/lib/cx";
import { formatFullDateTime } from "@/foundation/ui/lib/time";
import { useKeyedStore } from "@/foundation/ui/store/useStore";
import { useEditedProject } from "@/features/projects/ui";
import { FoundDetails } from "@/features/projectTrust/ui/FoundDetails";
import { forgetMcps, foundStore, placeKey, projectTrustStore, sendTrust } from "@/features/projectTrust/ui/trustStores";
import { SettingsMark } from "@/features/settings/ui";
import { TRUST_SETTINGS_ACTION_LABELS, trustSettingsOf, trustSettingsRequest, type TrustMcpRow, type TrustSettingsAction } from "./trustSettingsModel";
import { TRUST_FOUND_ITEM_NAME, TRUST_MCP_SERVERS_ITEM_NAME, TRUST_STATE_ITEM_NAME } from "@shared/projectTrust/settingsNames";

/** まだ答えていない MCP の選び（どちらのボタンも選んでいない形にする） */
const PENDING = "pending";

/**
 * プロジェクトの設定の「信頼」: 信頼の状態と決めた日時・信頼する／しない／取り消す・覚えた MCP の答え（使う・使わないに変える・忘れる）・
 * 本体の作業場所で見つけたもの（ワークツリーの中身は、そのチャットの信頼の確かめで見る）
 */
export function TrustSection() {
  const project = useEditedProject();
  const trust = useKeyedStore(projectTrustStore, project.id).data;
  const found = useKeyedStore(foundStore, placeKey(project.id, null)).data;
  const action = useAction();
  if (!trust || !found) {
    return (
      <section className="section">
        <h2>信頼</h2>
        <p className="muted small">確認中…</p>
      </section>
    );
  }
  const view = trustSettingsOf(trust, found);
  const busy = action.busy !== null;
  const decide = (a: TrustSettingsAction) => void action.run(a, () => sendTrust(project.id, trustSettingsRequest(a, found)));
  const answer = (row: TrustMcpRow, value: McpAnswer) => void action.run(row.key, () => sendTrust(project.id, { kind: "answer", answers: [{ file: row.file, name: row.name, answer: value }] }));
  const forget = (row: TrustMcpRow) => void action.run(row.key, () => forgetMcps(project.id, [{ file: row.file, name: row.name }]));

  return (
    <section className="section">
      <h2>信頼</h2>
      <p className="muted small">
        リポジトリにある AI の設定（フック・MCP サーバー・プラグイン）を、AI と一緒に動かすかを決めます。どれも砂場の外で、あなたと同じ権限で動くので、人から受け取ったリポジトリは中身を確かめてから信頼してください。
      </p>
      <div className="form">
        <SettingsMark id={TRUST_STATE_ITEM_NAME.id}>
          <Field as="div" label={TRUST_STATE_ITEM_NAME.label} help={view.note}>
            <div className="trust-settings-state">
              <span className="trust-settings-state-name">{view.state}</span>
              {trust.decided_at && <span className="muted small">{formatFullDateTime(trust.decided_at)} に決めました</span>}
              {view.actions.map((a) => (
                <button key={a} type="button" className={cx("btn", a === "trust" && "btn-primary")} data-size="sm" disabled={busy} onClick={() => decide(a)}>
                  {TRUST_SETTINGS_ACTION_LABELS[a]}
                </button>
              ))}
            </div>
          </Field>
        </SettingsMark>
        <SettingsMark id={TRUST_MCP_SERVERS_ITEM_NAME.id}>
          <Field
            as="div"
            label={TRUST_MCP_SERVERS_ITEM_NAME.label}
            help="使わないにした MCP は、Claude Code・Codex では止めて始め、Gemini はその作業場所では使えません。忘れると、まだ設定にあれば次にチャットを開いたときにまた聞きます。"
          >
            {view.mcps.length === 0 ? (
              <span className="muted small">覚えた MCP サーバーはありません。</span>
            ) : (
              <ul className="trust-settings-mcps">
                {view.mcps.map((row) => (
                  <li key={row.key} className="trust-settings-mcp">
                    <div className="trust-settings-mcp-text">
                      <span className="trust-settings-mcp-name">{row.name}</span>
                      <span className="trust-settings-mcp-place">
                        {row.ai ? `${row.file}（${row.ai}）` : row.file}
                        {row.answer === null && "・まだ答えていません"}
                        {!row.present && "・いまの設定にはありません"}
                      </span>
                    </div>
                    <Segmented<McpAnswer | typeof PENDING>
                      size="sm"
                      label={`${row.name} を使うか`}
                      value={row.answer ?? PENDING}
                      options={MCP_ANSWERS.map((a) => ({ value: a, label: MCP_ANSWER_LABELS[a], disabled: busy }))}
                      onChange={(value) => value !== PENDING && answer(row, value)}
                    />
                    {row.answer !== null && (
                      <button type="button" className="btn" data-size="sm" disabled={busy} onClick={() => forget(row)}>
                        忘れる
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Field>
        </SettingsMark>
        <SettingsMark id={TRUST_FOUND_ITEM_NAME.id}>
          <Field as="div" label={TRUST_FOUND_ITEM_NAME.label} help="設定ファイルを読んで並べているだけで、何も動かしていません。">
            <span className="small">{found.places.length > 0 ? foundSummary(found) : "AI の設定の置き場はありません"}</span>
            <FoundDetails found={found} projectId={project.id} worktree={null} fromDialog />
          </Field>
        </SettingsMark>
      </div>
      <ErrorText message={action.error} />
    </section>
  );
}
