import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { registerCodeSelection } from "@/foundation/ui/code/codeSelection";
import { pickedInCode } from "./codePick";

test("pickedInCode: CodeSelection に aiCode があるときは引用だけ aiCode を使い、コピー用の code.text は元のままにする", () => {
  const host = {
    dataset: { quotePath: "~/.claude/settings.json" },
    contains: (el: unknown) => el === host,
    closest: (sel: string) => (sel === "[data-quote-path]" ? host : null),
  } as unknown as HTMLElement;
  vi.stubGlobal("document", { activeElement: host });
  const unregister = registerCodeSelection(host, () => ({
    from: 2,
    to: 3,
    text: '"apiKey": "real-secret"',
    code: '  "apiKey": "real-secret"',
    aiCode: '  "apiKey": "●●●"',
    rect: { left: 0, top: 0, width: 100 },
  }));
  try {
    const picked = pickedInCode(host);
    assert.ok(picked);
    assert.ok(picked.quote.includes("●●●"), "AI に渡す引用は伏せ字になる");
    assert.ok(!picked.quote.includes("real-secret"), "AI に渡す引用に本物の値は入らない");
    assert.equal(picked.code.text, '  "apiKey": "real-secret"', "コピー用の文は本物のまま");
  } finally {
    unregister();
    vi.unstubAllGlobals();
  }
});
