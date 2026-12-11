import { isMcpTrouble, MCP_LOGIN_HINTS, MCP_ROW_STATE_LABELS, type McpRow } from "@shared/projectTrust/mcpRows";
import { PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";
import { Dialog } from "@/foundation/ui/kit/Dialog";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { cx } from "@/foundation/ui/lib/cx";
import { projectTrustApi } from "./api";

/** ダイアログの上の 1 行（いつの様子か） */
function captionOf({ provider, reports, started, live }: { provider: ProviderId; reports: boolean; started: boolean; live: boolean }): string {
  if (!reports) return `${PROVIDER_LABELS[provider]} は MCP サーバーの様子を知らせないので、作業場所の設定ファイルにある名前だけを並べています`;
  if (!started) return "まだ AI を動かしていないので、作業場所の設定ファイルにある名前だけを並べています（つながるかは、送ったあとに分かります）";
  return live ? "いまの作業の様子です" : "最後の作業のときの様子です（次に送ると、もう一度つなぎます）";
}

/**
 * MCP のピルのダイアログ: MCP ごとに、名前・どこの設定か・状態（失敗の理由・ログインの案内）。失敗・ログインが要るものは、作業中で途中でつなぎ直せる AI なら
 * 「つなぎ直す」（結果は AI が知らせる様子で届き、行が変わる）、ほかは次に送ったときに、もう一度つなぐと書く
 */
export function McpDialog({
  rows,
  provider,
  chatId,
  reports,
  started,
  live,
  canReconnect,
  onClose,
}: {
  rows: McpRow[];
  provider: ProviderId;
  chatId: number | null;
  /** その AI が様子を知らせるか */
  reports: boolean;
  /** この作業（か最後の作業）で AI が様子を知らせたか */
  started: boolean;
  /** チャットが作業中か */
  live: boolean;
  canReconnect: boolean;
  onClose: () => void;
}) {
  const reconnect = (name: string) => {
    if (chatId === null) return;
    void projectTrustApi("POST /api/chats/:chatId/trust/mcps/reconnect", { params: { chatId }, body: { name } }).catch(reportFailure("MCP サーバーをつなぎ直せませんでした"));
  };
  return (
    <Dialog title="MCP サーバー" className="mcp-dialog" size={520} onClose={onClose} actions={<DialogActions onCancel={onClose} cancelLabel="閉じる" />}>
      <p className="mcp-dialog-caption">{captionOf({ provider, reports, started, live })}</p>
      <ul className="mcp-dialog-rows">
        {rows.map((row) => {
          const trouble = isMcpTrouble(row.state);
          const hint = row.state === "needs_auth" ? MCP_LOGIN_HINTS[provider]?.(row.name) : undefined;
          return (
            <li key={row.name} className="mcp-row">
              <div className="mcp-row-head">
                <span className="mcp-row-name">{row.name}</span>
                <span className={cx("mcp-row-state", row.state)}>{MCP_ROW_STATE_LABELS[row.state]}</span>
                {trouble && canReconnect && (
                  <button type="button" className="btn mcp-row-reconnect" data-size="sm" onClick={() => reconnect(row.name)}>
                    つなぎ直す
                  </button>
                )}
              </div>
              <div className="mcp-row-place">{row.place}</div>
              {row.error && <div className="mcp-row-error">{row.error}</div>}
              {hint && <div className="mcp-row-note">{hint}</div>}
              {trouble && !canReconnect && started && <div className="mcp-row-note">次に送ったときに、もう一度つなぎます</div>}
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
