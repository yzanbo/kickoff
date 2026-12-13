# ACP の変換係（`providers/acp`）

Agent Client Protocol で話す AI（Cursor の `agent acp`・Gemini の `agy acp`）の共通の実装。CLI ごとの違いは `AcpProviderSpec`（`cursor/`・`gemini/` が決める）で分け、AI の名前で if を書かない。

## 地図
- `spec.ts`（CLI ごとの違い `AcpProviderSpec`）・`provider.ts`（状態・実行の起動・`ask`）・`agent.ts`（エージェントの起動・実行の外の用事の起動 `openOutside`）・`turn.ts`（1 回の実行）・`prompting.ts`（指示を送る・作業中に伝える）・`updates.ts`（知らせを記録に）・`permissions.ts`（権限の頼みに守りを当てる。守る置き場の変更は聞かずに断る）。
- `config.ts`（モード・設定の選択肢）・`catalog.ts`（モデルの一覧と / のコマンドの覚え）・`compact.ts`（手での圧縮）・`delegation.ts`（サブエージェント・計画の文書）・`sandbox.ts`（包む砂場。守る置き場と CLI の設定は書かせない）・`usage.ts`（プランの使用枠）・`fork.ts`（会話を写す `session/fork`）。
- `auth.ts`・`loginState.ts`（ログインと、会話を開いた・断られたことでの覚えの直し `acpLoginWatch`）。

## 決まり
- 作業中の発言・断った理由は指示の後に次の指示で送る（`steer` の CLI は発言をすぐ）。断ったあと CLI が止めた一緒に頼んだツール（いまの指示の中身のない failed）は `SKIPPED_AFTER_REJECT` と出す。画像は `promptCapabilities.image` のときだけ image の塊でも渡す。
- `ask`（名前付け・要約）は一時フォルダの新しい会話で聞き、消す API がなければ閉じるだけ（agy は消す API がないので、agy の会話の記録（`~/.gemini` の置き場）に残る）。
- モデル・深さ・コマンドは ACP に一覧を聞く API がないので、`AcpCatalog` に覚える。モデルごとの深さ（`thought_level`）は、一時フォルダの確かめの会話で各モデルへ `session/set_config_option` して返った `configOptions`・`config_option_update` から集める（モデルが 1 つだけなら確かめ直ししない。失敗したら 5 分は確かめ直さない）。実行時もモデルを先に切り替えて、その応答の `configOptions` から深さ（`max` は `xhigh` があれば変換）を送る。
- 手での圧縮は `/compact` の文だけを送る（`compact.ts`）。圧縮の知らせ（`compaction_update`）が来ず、/ のコマンドに `compact` があれば、`end_turn` で Kickoff が圧縮の記録を出す。自動の圧縮は知らせがなければ見分けられないので出さない。
- サブエージェント（`subagentOf`）は Agent の 1 行にし、結果は作業の終わりに出す。ほかの会話から届いたツールだけをその下に出す（発言・使用量は出さない）。計画モードで書いた計画の文書（`planFileOf`）は、作業の終わりに ExitPlanMode の形で出す（承認は聞かない）。
- 会話を写すのは `session/fork`（初期化の答えが `sessionCapabilities.fork` を名乗るときだけ）。agy は丸ごと写す（時点は指せない）ので `spec.sessionFork: "whole"` で `copySession` にし、chat は会話の最後の時点からだけ使う。ACP が時点を指す分岐を出したら、印を足して `fork` を持たせる。
- 使用枠は ACP の外の CLI のコマンド（`spec.usage`）で読む（`usage_update` は文脈の量で枠ではない）。入っていない・API キー・ログインしていない（覚えか、ログインの確かめの答え）ときは起動せずに理由を返し、CLI がログインしていないと答えたら覚えを直す。失敗は CLI のログを出さずに短い理由で投げる。
- プランは `spec.login.planOf` で整えた値を `AcpLoginState` に覚え、`status()` の `plan`・`detail` と `readAcpUsage` の `ProviderUsage.plan` へ反映する。
