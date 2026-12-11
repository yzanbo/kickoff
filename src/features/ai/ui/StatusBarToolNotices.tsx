import { TriangleAlert } from "lucide-react";
import { openSettings } from "@/features/settings/ui";
import { useGitHubStatus, useProviders } from "./stores/providers";
import { toolNotices } from "./toolNotices";

/** ステータスバーの、Claude Code・gh が使えないときのチップ（ふだんは出さない。押すと設定の「接続」を開き、そこで確かめ直す） */
export function StatusBarToolNotices() {
  const providers = useProviders();
  const github = useGitHubStatus();
  return toolNotices(providers.data, github.data).map((n) => (
    <button key={n.key} type="button" className="status-bar-button conn-down" title={n.title} onClick={() => openSettings("connection")}>
      <TriangleAlert size={13} aria-hidden /> {n.label}
    </button>
  ));
}
