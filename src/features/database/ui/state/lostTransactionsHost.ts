// DB の処理が止まって、SQL のタブのコミットしていない変更が消えたことを知らせる（SQLite の文を止めると、ほかのタブの変更も消える）。
// 消えたタブが裏にある・DB の画面を閉じていることもあるので、アプリの根で受ける
import type { AppHost } from "@/foundation/ui/shell/points";
import { useServerEvent } from "@/foundation/ui/api/events";
import { showStickyToast } from "@/foundation/ui/kit/toast";
import { dropLostTransactions } from "./sqlSessions";

export const lostTransactionsHost: AppHost = {
  id: "database.lostTransactions",
  windows: "both",
  useEffect() {
    useServerEvent("db_transactions_lost", (e) => {
      const count = dropLostTransactions(e.sessions);
      // 気づかずに続けると、書いたつもりの変更がないまま進むので、閉じるまで出す
      if (count > 0) showStickyToast(`DB の処理が止まったので、SQL のタブ ${count} 個の、コミットしていない変更が取り消されました`);
    });
  },
};
