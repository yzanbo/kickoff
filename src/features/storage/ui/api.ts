// 使用容量の API の呼び手（取り決めは @shared/storage/contract.ts）と、全体の店
import { storageContract } from "@shared/storage/contract";
import type { StorageOverview } from "@shared/storage/types";
import { client } from "@/foundation/ui/api/client";
import { useQuery } from "@/foundation/ui/query/useQuery";
import { createStore } from "@/foundation/ui/store/createStore";
import { useStore } from "@/foundation/ui/store/useStore";

export const storageApi = client(storageContract);

const overviewStore = createStore<StorageOverview>({
  load: () => storageApi("GET /api/storage"),
  reloadOn: { storage: true },
});

/** 全体の大きさ。画面を開いたときに 1 回だけ測り始める（知らせで読み直すたびに頼むと、測り終わらない） */
export function useStorageOverview() {
  const opened = useQuery("storage-open", async () => overviewStore.set(await storageApi("POST /api/storage/open")));
  const { data, error } = useStore(overviewStore);
  return { data, error: opened.error?.message ?? error };
}
