# Kickoff 機能の一覧

作ってある機能の受け入れの一覧。最後に確かめたコミット: 98d53ceb
列: 持ち主はフォルダ名（`土台:core|ui|desktop|shared`・組み立て `app`・スマホ `mobile`・`道具`）、確かめ方は `T:<テスト名>`（同名はパスの後ろも: `codex/provider`）/ `E:<通しの確かめ>`（`npm run fixture:seed` → `npm run dev:fixture` のあと `node scripts/e2e/run.mjs <名前>`。フックでは流れない）/ `M`（手で見る）。（一部）は作りかけ。

## 前提
- Kickoff は Mac（Apple Silicon）の Electron アプリ。利用者はアプリの開発者で、作るアプリの種類・技術・デプロイ先は限らない。
- チャットが中心: 作業場所・グループ・状態で分けたチャットを並べ AI と並行して進める。作業中・回答待ちがすぐ分かり、チャット・作業場所・差分・PR が 1 か所でつながる。
- 関門（確定のボタンで次へ進む）は設けない。AI の役割と権限はどのチャットも同じで、承認の仕方は権限モードで選ぶ。
- 要件などの文書・デプロイの手順はリポジトリ（`docs/` など）に置き、Kickoff の DB に持たない。
- AI はチャットごとに選ぶ（Claude Code・Codex・Gemini・GitHub Copilot・Cursor）。既定は各 CLI のログイン（サブスク）で、API キーも選べる。
- 外出中はスマホで承認・質問に答え、進み具合を見て次の指示を出す。

## 頭ごとのファイル
| 頭 | 中身 | ファイル |
|---|---|---|
| `PRJ` | プロジェクト | `docs/features/prj.md` |
| `LST` | 一覧と画面の構成 | `docs/features/lst.md` |
| `CHT` | チャットの画面 | `docs/features/cht.md` |
| `RUN` | 送る・実行する | `docs/features/run.md` |
| `SUB` | サブエージェント・子チャット | `docs/features/sub.md` |
| `ATT` | 添付・定型文・AI に渡す | `docs/features/att.md` |
| `VOI` | 音声入力 | `docs/features/voi.md` |
| `NOTE` | ノート | `docs/features/note.md` |
| `TSK` | タスク | `docs/features/tsk.md` |
| `CAND` | タスク候補 | `docs/features/cand.md` |
| `WAIT` | タスクの完了待ち | `docs/features/wait.md` |
| `PROG` | タスクの作業の進み（行の背景の青） | `docs/features/prog.md` |
| `CODE` | コードと Git | `docs/features/code.md` |
| `TERM` | ターミナル・ブラウザ | `docs/features/term.md` |
| `DB` | DB・Docker・ポート | `docs/features/db.md` |
| `GH` | GitHub・CI | `docs/features/gh.md` |
| `AIT` | AI の Kickoff 操作ツール | `docs/features/ait.md` |
| `MOB` | スマホ連携 | `docs/features/mob.md` |
| `SET` | 設定・使用状況・通知 | `docs/features/set.md` |
| `BASE` | 土台（保存・守り・OS） | `docs/features/base.md` |
| `NF` | 非機能 | `docs/features/nf.md` |
