import assert from "node:assert/strict";
import { test } from "vitest";
import { createFoldCache, foldedMatcher, foldForMatch, matchName, nameMatcher, type NameMatchTarget } from "./nameMatch";

const named = (...names: string[]): NameMatchTarget => ({ names });
const kindOf = (query: string, target: NameMatchTarget) => matchName(query, target)?.kind ?? null;
const scoreOf = (query: string, target: NameMatchTarget) => {
  const m = matchName(query, target);
  assert.ok(m, `${query} が当たらない`);
  return m.score;
};

test("matchName: ひらがなとカタカナ・全角と半角・大文字と小文字を同じ文字として扱う", () => {
  assert.equal(kindOf("どっかー", named("ドッカーの設定")), "prefix");
  assert.equal(kindOf("ｋｉｃｋｏｆｆ", named("kickoff")), "exact");
  assert.equal(kindOf("KICKOFF", named("kickoff")), "exact");
  assert.equal(kindOf("ﾄﾞｯｶｰ", named("ドッカー")), "exact");
  assert.equal(kindOf("ゔぃ", named("ヴィジュアル")), "prefix");
});

test("matchName: 名前の頭から・言葉の頭から・途中の順に点数が下がる", () => {
  assert.equal(kindOf("dock", named("Docker")), "prefix");
  assert.equal(kindOf("arch", named("docs/architecture.md")), "wordPrefix");
  assert.equal(kindOf("pal", named("CommandPalette.tsx")), "wordPrefix");
  assert.equal(kindOf("63", named("task63")), "wordPrefix");
  assert.equal(kindOf("ock", named("Docker")), "substring");
  assert.ok(scoreOf("dock", named("Docker")) > scoreOf("arch", named("docs/architecture.md")));
  assert.ok(scoreOf("arch", named("docs/architecture.md")) > scoreOf("ock", named("Docker")));
});

test("matchName: 同じ合い方なら、名前に占める打った文字の割合が大きいほど上", () => {
  assert.ok(scoreOf("dock", named("Docker")) > scoreOf("dock", named("Docker の設定のメモ")));
  // 飛び飛びでも、当たった広がりが同じなら短い名前が上
  assert.ok(scoreOf("dkr", named("Docker")) > scoreOf("dkr", named("Docker の設定のメモ")));
});

test("matchName: 打った文字が順に含まれていれば飛び飛びでも当て、途中で当たるものより低くする", () => {
  assert.equal(kindOf("dkr", named("Docker")), "subsequence");
  assert.equal(kindOf("cmdpal", named("CommandPalette.tsx")), "subsequence");
  assert.equal(kindOf("変確", named("変更の確認")), "subsequence");
  assert.equal(kindOf("kckf", named("kickoff")), "subsequence");
  assert.ok(scoreOf("ock", named("Docker")) > scoreOf("dkr", named("Docker")));
});

test("matchName: 1 文字の打ち間違いは許さず、長い名前の中の離れた文字でも当てない", () => {
  assert.equal(kindOf("dokcer", named("Docker")), null);
  assert.equal(kindOf("dkr", named("docs/kickoff/readme.md")), null);
  assert.equal(kindOf("", named("Docker")), null);
  assert.equal(kindOf("   ", named("Docker")), null);
});

test("matchName: ほかの言い方（読み・英語）も名前と同じ重さで、手がかり（プロジェクトの名前）は名前より低く当てる", () => {
  const changes: NameMatchTarget = { names: ["変更", "へんこう", "henkou", "diff"] };
  assert.equal(kindOf("へんこう", changes), "exact");
  assert.equal(kindOf("henk", changes), "prefix");
  assert.equal(kindOf("diff", changes), "exact");
  const chat: NameMatchTarget = { names: ["ログインを直す"], extras: ["kickoff"] };
  assert.ok(scoreOf("ろぐ", chat) > scoreOf("kickoff", chat));
  // 手がかりは飛び飛びでは当てない
  assert.equal(kindOf("kckf", chat), null);
});

test("matchName: 言葉が 2 つ以上なら、名前のひと続きか、言葉ごとに名前か手がかりで当てる（どれかが外れたら外れ）", () => {
  assert.equal(kindOf("docker の", named("Docker の設定")), "prefix");
  const chat: NameMatchTarget = { names: ["ログインを直す"], extras: ["kickoff"] };
  assert.notEqual(kindOf("kickoff ろぐいん", chat), null);
  assert.equal(kindOf("kickoff ほげ", chat), null);
  // 言葉ごとに当てたときは、名前がぴったりでも「ぴったり」にしない
  assert.notEqual(kindOf("ログインを直す kickoff", chat), "exact");
});

test("nameMatcher: 同じ言葉でたくさんの相手を照合しても、matchName と同じ合い方", () => {
  const targets: NameMatchTarget[] = [{ names: ["LoginForm.tsx", "src/LoginForm.tsx"] }, { names: ["Docker の設定"], extras: ["alpha"] }, { names: ["readme.md"] }, { names: ["変更"], extras: ["feat/login"] }];
  for (const query of ["login", "ろぐいん", "Docker 設定", "alpha docker", "rdm", "", "feat/log"]) {
    const match = nameMatcher(query);
    for (const target of targets) assert.deepEqual(match(target), matchName(query, target), `${query} / ${target.names[0]}`);
  }
});

test("nameMatcher: 作り置き（createFoldCache）を渡しても、覚えた形を使う 2 回目も、渡さないときと同じ合い方", () => {
  // ASCII だけのパス（覚えない）・日本語（覚える）・全角・長い本文（覚えない）・小文字で長さが変わる文字
  const body = "ログインの画面を直した。".repeat(40);
  const targets: NameMatchTarget[] = [
    { names: ["CommandPalette.tsx", "src/features/palette/ui/CommandPalette.tsx"], extras: ["src/features/palette/ui"] },
    { names: ["ログインを直す"], extras: ["kickoff", body] },
    { names: ["ＤＯＣＫＥＲの設定"] },
    { names: ["İstanbul"] },
  ];
  const cache = createFoldCache();
  for (const query of ["pal", "cmdpal", "ろぐいん", "docker", "画面", "直した ろぐ", "palette ui", "istanbul", "i"]) {
    const plain = nameMatcher(query);
    for (const pass of ["1 回目", "2 回目"]) {
      const cached = nameMatcher(query, cache);
      for (const target of targets) assert.deepEqual(cached(target), plain(target), `${pass}: ${query} / ${target.names[0]}`);
    }
  }
  // 長い本文の中の言葉も当てる（作り置きに入らなくても照合はする）
  assert.equal(kindOf("直した", { names: ["ログインを直す"], extras: [body] }), "substring");
});

test("foldedMatcher: 前もってそろえた相手（foldForMatch）でも、nameMatcher と同じ合い方", () => {
  // ASCII だけ・日本語・全角・長い本文・小文字で長さが変わる文字・手がかりだけの相手（コミットの本文）
  const body = "ログインの画面を直した。".repeat(40);
  const targets: NameMatchTarget[] = [
    { names: ["CommandPalette.tsx", "src/features/palette/ui/CommandPalette.tsx"], extras: ["src/features/palette/ui"] },
    { names: ["ログインを直す"], extras: ["kickoff", body] },
    { names: ["ＤＯＣＫＥＲの設定"] },
    { names: ["İstanbul"] },
    { names: [], extras: [body] },
  ];
  const folded = targets.map((t) => ({ names: t.names.map(foldForMatch), extras: t.extras?.map(foldForMatch) }));
  for (const query of ["pal", "cmdpal", "ろぐいん", "docker", "画面", "直した ろぐ", "palette ui", "istanbul", "i", "", "ログインを直す kickoff"]) {
    const plain = nameMatcher(query);
    const match = foldedMatcher(query);
    targets.forEach((target, i) => assert.deepEqual(match(folded[i]), plain(target), `${query} / ${target.names[0] ?? "本文"}`));
  }
});
