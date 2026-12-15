import assert from "node:assert/strict";
import { test } from "vitest";
import { deferred, settle } from "@shared/foundation/testing/async";
import type { AppliedTheme } from "@/foundation/ui/theme/appliedTheme";
import { createMermaidRenderer, mermaidBoxHeight, mermaidEstimate, rememberMermaidHeight } from "./renderMermaid";

test("mermaidEstimate: 枠の最小 96px に空でない 1 行ごとに 22px、上限 600px", () => {
  assert.equal(mermaidEstimate("graph TD"), 118);
  assert.equal(mermaidEstimate("graph TD\n  A-->B\n\n  B-->C\n"), 96 + 22 * 3);
  assert.equal(mermaidEstimate(Array.from({ length: 40 }, (_, i) => `A${i}-->B`).join("\n")), 600);
});

test("mermaidBoxHeight: 描いたときの高さを覚えていればそれ、なければ見積もり（0 は覚えない）", () => {
  const code = "graph LR\n  覚える-->高さ";
  assert.equal(mermaidBoxHeight(code), mermaidEstimate(code));
  rememberMermaidHeight(code, 0);
  assert.equal(mermaidBoxHeight(code), mermaidEstimate(code));
  rememberMermaidHeight(code, 321);
  assert.equal(mermaidBoxHeight(code), 321);
});

test("createMermaidRenderer: 描画後はキャッシュされ、2 回目以降は draw を呼ばず同期 cached も返す", async () => {
  const calls: { code: string; theme: AppliedTheme }[] = [];
  const renderer = createMermaidRenderer(async (code, theme) => {
    calls.push({ code, theme });
    return `<svg data-theme="${theme}">${code}</svg>`;
  });
  const code = "graph TD\n  A-->B";
  assert.equal(renderer.cached(code, "dark"), undefined);

  const svg1 = await renderer.render(code, "dark");
  assert.equal(svg1, '<svg data-theme="dark">graph TD\n  A-->B</svg>');
  assert.equal(renderer.cached(code, "dark"), svg1);
  assert.equal(renderer.cached(code, "light"), undefined);

  const svg2 = await renderer.render(code, "dark");
  assert.equal(svg2, svg1);
  assert.equal(calls.length, 1);
});

test("createMermaidRenderer: 同じ図の描画中に再び呼ばれたら、二重に描かず進行中の Promise を共有する", async () => {
  const calls: string[] = [];
  const d = deferred<string>();
  const renderer = createMermaidRenderer((code) => {
    calls.push(code);
    return d.promise;
  });
  const code = "graph TD\n  A-->B";
  const p1 = renderer.render(code, "dark");
  const p2 = renderer.render(code, "dark");
  assert.equal(p1, p2);

  await settle();
  assert.deepEqual(calls, [code]);

  d.resolve("<svg>shared</svg>");
  assert.equal(await p1, "<svg>shared</svg>");
  assert.equal(await p2, "<svg>shared</svg>");
  assert.equal(renderer.cached(code, "dark"), "<svg>shared</svg>");
});

test("createMermaidRenderer: 異なる図は前の描画が終わってから 1 つずつ順に描く", async () => {
  const started: string[] = [];
  const gates = new Map<string, ReturnType<typeof deferred<string>>>();
  const renderer = createMermaidRenderer((code) => {
    started.push(code);
    const d = deferred<string>();
    gates.set(code, d);
    return d.promise;
  });

  const p1 = renderer.render("graph TD\n  1-->2", "dark");
  const p2 = renderer.render("graph TD\n  3-->4", "dark");
  await settle();
  assert.deepEqual(started, ["graph TD\n  1-->2"]);

  gates.get("graph TD\n  1-->2")?.resolve("<svg>1</svg>");
  assert.equal(await p1, "<svg>1</svg>");
  await settle();
  assert.deepEqual(started, ["graph TD\n  1-->2", "graph TD\n  3-->4"]);

  gates.get("graph TD\n  3-->4")?.resolve("<svg>2</svg>");
  assert.equal(await p2, "<svg>2</svg>");
});

test("createMermaidRenderer: 描画が失敗したらキャッシュせず inFlight も片付き、再試行や後続の図が動く", async () => {
  let count = 0;
  const renderer = createMermaidRenderer(async (code) => {
    count += 1;
    if (count === 1) throw new Error("draw failed");
    return `<svg>${code}</svg>`;
  });

  const code = "graph TD\n  Bad-->Retry";
  const next = "graph TD\n  Good-->Next";
  const pFail = renderer.render(code, "dark");
  const pNext = renderer.render(next, "dark");

  await assert.rejects(pFail, { message: "draw failed" });
  assert.equal(renderer.cached(code, "dark"), undefined);
  assert.equal(await pNext, `<svg>${next}</svg>`);

  // 失敗後は inFlight が消えているので、もう一度試せる
  const retried = await renderer.render(code, "dark");
  assert.equal(retried, `<svg>${code}</svg>`);
  assert.equal(renderer.cached(code, "dark"), `<svg>${code}</svg>`);
  assert.equal(count, 3);
});

test("createMermaidRenderer: 外の画像・CSS を読む図は draw を呼ばずに断る", async () => {
  let called = false;
  const renderer = createMermaidRenderer(async () => {
    called = true;
    return "<svg/>";
  });
  await assert.rejects(
    renderer.render('flowchart TD\n  A@{ img: "https://example.com/a.png" }', "dark"),
    { message: "外の画像・CSS を読む図は描きません" },
  );
  assert.equal(called, false);
});
