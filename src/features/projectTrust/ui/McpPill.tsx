import "./McpPill.css";
import { Plug } from "lucide-react";
import { useState } from "react";
import { providerCan } from "@shared/ai/providers";
import { mcpsOf } from "@shared/projectTrust/found";
import { mcpPillOf, mcpRowsOf } from "@shared/projectTrust/mcpRows";
import { useKeyedStore } from "@/foundation/ui/store/useStore";
import { cx } from "@/foundation/ui/lib/cx";
import { ChipWord, useKnownChat } from "@/features/chat/ui";
import type { ComposerPillProps } from "@/features/composer/ui";
import { McpDialog } from "./McpDialog";
import { chatMcpsStore, foundStore, placeKey, projectTrustStore } from "./trustStores";

/**
 * 入力欄の上の MCP のピル（ノートのピルと同じ列。composerSlots の pill）: 「MCP 4」「MCP 3・1 つ止めている」、失敗・ログインが要るがあれば赤く「MCP 1 つ失敗」。
 * 押すとダイアログで MCP ごとの様子を見せる（会話の中には出さない）。Kickoff の道具は数えない。MCP が 1 つもなければ出さない。
 * AI を始める前（送る前の欄・まだ知らせのない作業）は、作業場所の設定ファイルの名前だけ（まだ動かしていない）
 */
export function ComposerMcpPill({ projectId, worktree, provider, chatId }: ComposerPillProps) {
  const [open, setOpen] = useState(false);
  const trust = useKeyedStore(projectTrustStore, projectId).data;
  const found = useKeyedStore(foundStore, placeKey(projectId, worktree)).data;
  const mcps = useKeyedStore(chatMcpsStore, chatId ?? undefined).data;
  const chat = useKnownChat(chatId ?? 0);
  if (!found) return null;
  const reports = providerCan(provider, "mcp_status");
  const rows = mcpRowsOf({
    found: mcpsOf(found, provider),
    decisions: trust?.mcps ?? [],
    stopped: mcps?.stopped ?? [],
    servers: mcps?.servers ?? null,
    reports,
  });
  const pill = mcpPillOf(rows);
  if (!pill) return null;
  // 作業中で、その AI が作業の途中でつなぎ直せるときだけ、つなぎ直すボタンを出す（ほかは次に送ったときに、もう一度つなぐ）
  const working = chat?.status === "running";
  return (
    <>
      <button
        type="button"
        className={cx("composer-chip pill", "mcp-pill", pill.trouble && "trouble", open && "open")}
        title="この作業で使う MCP サーバーと、つながったか（押すと MCP ごとの様子）"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Plug size={14} className="chip-icon" aria-hidden />
        <ChipWord>{pill.text}</ChipWord>
      </button>
      {open && (
        <McpDialog
          rows={rows}
          provider={provider}
          chatId={chatId}
          reports={reports}
          live={working}
          started={Boolean(mcps?.servers)}
          canReconnect={working && providerCan(provider, "mcp_reconnect")}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
