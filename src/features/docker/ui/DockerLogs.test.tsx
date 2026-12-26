import { expect, onTestFinished, test, vi } from "vitest";
import type { DockerLogEvent } from "@shared/docker/types";
import { swapContributions } from "@/foundation/ui/points";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { DockerLogView } from "./DockerLogs";
import type { DockerLogTarget } from "./dockerLogView";

installMemoryStorage();

const service = (name: string) => ({ name, containers: [{ id: name, name }], oneoffs: [] });
const target: DockerLogTarget = { url: "/logs", before: async () => ({ lines: [] }), services: [service("web"), service("db")], handOff: null };

async function open(texts: string[]) {
  onTestFinished(swapContributions([]));
  let send!: (event: DockerLogEvent) => Promise<void>;
  vi.stubGlobal(
    "EventSource",
    class {
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      constructor() {
        send = (event) =>
          run(async () => {
            this.onmessage?.({ data: JSON.stringify(event) });
            await new Promise((resolve) => requestAnimationFrame(resolve));
          });
      }
      close() {}
    },
  );
  const request = { compose: "c", chips: null as string[] | null, nonce: 1 };
  const m = await mount(() => <DockerLogView target={target} request={{ ...request }} onClose={() => {}} />);
  let second = 0;
  const lines = (container: string, list: string[]) => send({ type: "lines", container, lines: list.map((text) => ({ ts: `2026-01-01T00:00:${String(second++).padStart(2, "0")}.000000000Z`, text })) });
  await send({ type: "sources", sources: [{ container: "web", label: "web", service: "web" }, { container: "db", label: "db", service: "db" }] as never });
  await lines("web", texts);
  const button = (label: string) => m.host.querySelector<HTMLButtonElement>(`button[aria-label^="${label}"]`)!;
  return {
    lines,
    chips: () => [...m.host.querySelectorAll(".docker-log-chip[aria-pressed=true]")].map((el) => el.textContent?.replace(" ✓", "")),
    pickChip: (name: string) => run(() => [...m.host.querySelectorAll<HTMLButtonElement>(".docker-log-chip")].find((b) => b.textContent?.startsWith(name))!.click()),
    ask: (chips: string[] | null) => ((request.chips = chips), request.nonce++, m.draw()),
    latest: () => m.host.querySelector(".docker-logs-latest")?.textContent ?? null,
    toLatest: () => run(() => m.host.querySelector<HTMLButtonElement>(".docker-logs-latest")!.click()),
    openFind: () => run(() => button("ログの中を探す").click()),
    toggleCase: () => run(() => m.host.querySelector<HTMLButtonElement>(".docker-logs-find button[aria-pressed]")!.click()),
    find: (text: string) =>
      run(() => {
        const input = m.host.querySelector<HTMLInputElement>(".docker-logs-find input[type=text]")!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }),
    next: () => run(() => button("次へ").click()),
    count: () => m.host.querySelector(".docker-logs-find")?.textContent ?? "",
  };
}

test("↑↓ で一致へ移ったら流れを止める。一致が 1 つで移る先が同じなら、戻した流れを止め直さない", async () => {
  const t = await open(["alpha", "beta", "alpha beta"]);
  await t.openFind();
  await t.find("alpha");
  expect(t.latest()).toBeNull();
  await t.next();
  expect(t.latest()).toContain("最新へ");
  await t.toLatest();
  await t.next();
  expect(t.latest()).toContain("最新へ");

  await t.find("alpha b");
  await t.toLatest();
  await t.next();
  expect(t.latest()).toContain("最新へ");
  await t.toLatest();
  await t.next();
  expect(t.latest()).toBeNull();
});

test("一致がなければ、↑↓ を押しても流れを止めない。新しい行が届いただけでも止めない", async () => {
  const t = await open(["alpha"]);
  await t.openFind();
  await t.find("ない文");
  await t.next();
  expect(t.latest()).toBeNull();
  await t.lines("web", ["gamma"]);
  expect(t.latest()).toBeNull();
});

test("探す言葉か探し方が変わったら、選んでいた一致を外す（行が届いただけなら残す）", async () => {
  const t = await open(["alpha", "alpha", "ALPHA"]);
  await t.openFind();
  await t.find("alpha");
  await t.next();
  await t.next();
  expect(t.count()).toContain("2/3");
  await t.lines("web", ["beta"]);
  expect(t.count()).toContain("2/3");
  await t.toggleCase();
  expect(t.count()).toContain("2 件");
  await t.next();
  await t.find("alph");
  expect(t.count()).toContain("2 件");
});

test("ログを開き直す頼みが来たらチップを選び直し、それまでは選んだチップのまま", async () => {
  const t = await open(["alpha"]);
  expect(t.chips()).toEqual(["web", "db"]);
  await t.pickChip("db");
  await t.lines("web", ["beta"]);
  expect(t.chips()).toEqual(["web"]);
  await t.ask(["db"]);
  expect(t.chips()).toEqual(["db"]);
  await t.ask(null);
  expect(t.chips()).toEqual(["web", "db"]);
});
