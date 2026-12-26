import { expect, test, vi } from "vitest";
import type { StorageKind, StorageOverview } from "@shared/storage/types";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { StorageUsage } from "./StorageUsage";

installMemoryStorage();

const overviewOf = (...kinds: StorageKind[]): StorageOverview => ({
  kinds: kinds.map((kind) => ({ kind, bytes: 1000, external: [], measured_at: null, measuring: false, failed: false, errors: 0, freeable_unknown: false })),
  measured_at: "2026-01-01T00:00:00Z",
  removal: null,
  notice: null,
});

test("消した種類がなくなって全体に戻っても、消し終えた文を出し、ほかの種類を開いたら消す", async () => {
  let overview = overviewOf("updateBackup", "caches");
  vi.stubGlobal("fetch", async (url: string) => Response.json(String(url).includes("/kinds/") ? { items: [], groups: [], notes: [] } : overview));
  const m = await mount(() => <StorageUsage />);
  const text = () => m.host.textContent ?? "";
  const open = (label: string) => run(() => [...m.host.querySelectorAll<HTMLElement>(".storage-kind")].find((el) => el.textContent?.includes(label))!.click());
  await vi.waitFor(() => expect(text()).toContain("Kickoff 関連の合計"));
  await open("更新前のデータベースの写し");
  expect(text()).not.toContain("Kickoff 関連の合計");
  overview = overviewOf("caches");
  await run(() => publishServerEvent({ type: "storage_removed", text: "消しました", clean: true }));
  await run(() => publishServerEvent({ type: "storage" }));
  await vi.waitFor(() => expect(text()).toContain("Kickoff 関連の合計"));
  expect(text()).toContain("消しました");
  await open("キャッシュ");
  expect(text()).not.toContain("消しました");
});
