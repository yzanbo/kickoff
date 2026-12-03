import assert from "node:assert/strict";
import { test } from "vitest";
import { repairMermaid } from "./mermaidRepair";

test("subgraph の題名にかっこ・空白があれば、ID を付けて引用符で囲む（ID として読める題名・引用符・ID[題名] はそのまま）", () => {
  const code = ["flowchart LR", "  subgraph 通信の暗号化（TLS / HTTPS）", "    A --> B", "  end", "  subgraph E2EE", "    C --> D", "  end"].join("\n");
  assert.equal(
    repairMermaid(code),
    ["flowchart LR", '  subgraph kickoff_sg1["通信の暗号化（TLS / HTTPS）"]', "    A --> B", "  end", "  subgraph E2EE", "    C --> D", "  end"].join("\n"),
  );
  const ok = ["graph TD", '  subgraph "題名 (1)"', "  end", '  subgraph s2["題名 (2)"]', "  end", "  subgraph s3 [題名]", "  end"].join("\n");
  assert.equal(repairMermaid(ok), ok);
});

test("箱の中身を引用符で囲む（中の [ ] ・( ) ・{ } と、中の \" は #quot; に）", () => {
  assert.equal(repairMermaid("flowchart LR\n  A[配列 [0]] --> B(送る (人))"), 'flowchart LR\n  A["配列 [0]"] --> B("送る (人)")');
  assert.equal(repairMermaid("flowchart LR\n  A{obj {a}} & B[[サブ (1)]]"), 'flowchart LR\n  A{"obj {a}"} & B[["サブ (1)"]]');
  assert.equal(repairMermaid("flowchart LR\n  A[/api/status]"), 'flowchart LR\n  A["/api/status"]');
  assert.equal(repairMermaid("flowchart LR\n  A[/入力 (1)/] --> B"), 'flowchart LR\n  A[/"入力 (1)"/] --> B');
  assert.equal(repairMermaid('flowchart LR\n  A[言う "やあ" (1)]'), 'flowchart LR\n  A["言う #quot;やあ#quot; (1)"]');
});

test("線の |…| を引用符で囲み、-- 文字 --> の中のかっこは箱と読まない", () => {
  assert.equal(repairMermaid("flowchart LR\n  A -->|暗号 (化)| B[受け取る (人)]"), 'flowchart LR\n  A -->|"暗号 (化)"| B["受け取る (人)"]');
  assert.equal(
    repairMermaid("flowchart LR\n  A[送る (人)] -- 暗号(化) --> S[サーバー] -- 暗号文 --> B"),
    'flowchart LR\n  A["送る (人)"] -- 暗号(化) --> S["サーバー"] -- 暗号文 --> B',
  );
});

test("引用符の中・設定の行・コメントはそのまま、flowchart でない図・直すところのない図は元の文を返す", () => {
  const ok = 'flowchart LR\n  %% メモ (1)\n  A["そのまま (1)"] --> B\n  classDef hot fill:#f96\n  click A "https://example.com"';
  assert.equal(repairMermaid(ok), ok);
  const seq = "sequenceDiagram\n  A->>B: こんにちは (1)";
  assert.equal(repairMermaid(seq), seq);
  assert.equal(repairMermaid("graph TD\n  A --> B"), "graph TD\n  A --> B");
});

test("前書きを飛ばして図の種類を見る・CRLF の改行もそろえる", () => {
  assert.equal(repairMermaid("---\ntitle: 図\n---\nflowchart LR\r\n  A[a (1)]"), '---\ntitle: 図\n---\nflowchart LR\n  A["a (1)"]');
});
