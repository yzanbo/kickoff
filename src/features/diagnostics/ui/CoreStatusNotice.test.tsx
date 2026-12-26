import { expect, test, vi } from "vitest";
import type { CoreState } from "@shared/foundation/ipc";
import { mount, run } from "@/foundation/ui/testing/render";
import { CoreStatusNotice } from "./CoreStatusNotice";

test("コアの知らせ: 起動し直すのに失敗した文は、様子が変わるまで出し、変わったら消す", async () => {
  let tell!: (status: { state: CoreState }) => void;
  let fail!: (e: Error) => void;
  const core = {
    state: async () => ({ state: "failed" }),
    onState: (fn: typeof tell) => ((tell = fn), () => {}),
    restart: () => new Promise<void>((_, reject) => (fail = reject)),
    wait: async () => {},
  };
  vi.stubGlobal("kickoff", { core });
  const m = await mount(() => <CoreStatusNotice />);
  const text = () => m.host.textContent ?? "";
  expect(text()).toContain("コアが止まりました");
  // 頼むと先に様子が変わり、失敗はそのあとに届く
  await run(() => m.host.querySelector("button")!.click());
  await run(() => tell({ state: "restarting" }));
  await run(() => fail(new Error("起動できません")));
  expect(text()).toContain("起動できません");
  await run(() => tell({ state: "failed" }));
  expect(text()).toContain("コアが止まりました");
  expect(text()).not.toContain("起動できません");
  await run(() => tell({ state: "ready" }));
  expect(text()).toBe("");
});
