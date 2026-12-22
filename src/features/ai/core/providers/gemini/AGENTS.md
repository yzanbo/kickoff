# Gemini のつなぎ込み（`providers/gemini`）

Antigravity CLI（`agy`）に固有の所。ACP の共通の動きは `acp/AGENTS.md`。

## 地図
- `provider.ts`（`AcpProviderSpec`・`TESTED_VERSION`）・`usage.ts`（使用枠。`agy usage --json`）・`subagents.ts`（子の手順・進捗・報告・入れ子）・`subagentRecords.ts`（会話の DB の読み方）・`subagentIds.ts`（子の会話の ID）・`removal.ts`（会話を消す）

## 決まり
- `TESTED_VERSION` を上げるときは、砂場外で `npm run probe:mcp -- agy`・`npm run probe:sessions -- agy` を流し、`call_mcp_tool`・`read_file`・`visual_id`・外部 MCP の計画拒否を確かめる（`docs/dev-guide.md`）。
- 会話を消す順: 本体 `conversations/<ID>.db` があるか → `agy conversations clean --dry-run <ID>` の表が本人とそのサブエージェントだけか → `--yes` → 本体が消えたのを見てから `brain/<ID>` を消す（agy が残すため）。表の形が違えば、消す命令を出さない。
- 会話が消えたかは答えの文でなく、本体のファイルで決める（「見つからない」は置き場が変わったときにも出る）。
- 親を消すとサブエージェントの会話も消え、その `brain/<子の ID>` は残る。ID は親の DB にしかないので、消す前に `saveLeftovers` で控える。写した会話も同じ子を指すので、写した会話どうしのどれかが使われていれば消さない。
- 裏で開く一時の会話（ログインとモデルの確かめ・`ask`・`probe:mcp`）は、`temporary.begin` で控えてから使い、agy が終わってから消す。落ちても毎時の片付けが控えから消す。開く所を足すときも同じ形にする。
- `ask` の利用上限の文は `askFailure` で失敗にする。

## 落とし穴
- 実際の深さは `configOptions` と子の記録（`transcript_full.jsonl` を先に見て、なければ `transcript.jsonl`）。
- agy の砂場は、守る置き場の上のフォルダの名前の変更と削除も止める。
- テストの置き場と命令は `testing/agyConversations.ts`（本物の `~/.gemini` を触らない）。
