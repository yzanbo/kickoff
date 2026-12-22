// 設定の「ゴミ箱と整理」の、片付けられていない AI の会話の知らせ（あるときだけ出す）
import { SESSION_CLEANUP_ITEM_NAME } from "@shared/chat/settingsNames";
import { useQuery } from "@/foundation/ui/query";
import { sessionCleanupApi } from "./api";
import { cleanupTroubleLines } from "./cleanupTroublesText";

export function CleanupTroubles() {
  const { data } = useQuery(["CleanupTroubles"], () => sessionCleanupApi("GET /api/session-cleanup"));
  const lines = data ? cleanupTroubleLines(data) : [];
  if (lines.length === 0) return null;
  return (
    <section className="section">
      <h2>{SESSION_CLEANUP_ITEM_NAME.label}</h2>
      {lines.map((line) => (
        <p key={line} className="muted small">
          {line}
        </p>
      ))}
    </section>
  );
}
