import type { ProviderStatus } from "@shared/ai/types";
import { CommandLine } from "@/foundation/ui/kit/CommandLine";

/**
 * 設定の「接続」の AI のカードに添える CLI のバージョンと、新しいバージョンの知らせ（コアの /api/providers の version・bundled・update）。
 * 同梱の Claude Code はバージョンだけ（上げるのは Kickoff の開発の側）。利用者が入れた CLI（Codex・Gemini の agy）は、新しいバージョンが出ていれば上げるコマンドも出す
 */
export function ProviderVersion({ provider }: { provider: Pick<ProviderStatus, "version" | "bundled" | "update"> }) {
  const { version, bundled, update } = provider;
  if (!version && !update) return null;
  return (
    <div className="provider-version">
      {version && <div className="muted small">バージョン {version}{bundled ? "（Kickoff に同梱）" : ""}</div>}
      {update && (
        <div className="provider-update">
          <div className="small">
            新しいバージョン {update.latest} が出ています（{update.source}）。ターミナルで流して上げてください。
          </div>
          <CommandLine command={update.command} />
        </div>
      )}
    </div>
  );
}
