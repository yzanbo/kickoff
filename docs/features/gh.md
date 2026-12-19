# GH GitHub・CI

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## 連携・一覧・中身・AI に渡す
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| GH-001 | gh のアカウントで GitHub につなぐ | github | T:routes.github |
| GH-002 | issue・PR の一覧を見る | github | M |
| GH-003 | 状態・ラベル・担当などで絞る | github | M |
| GH-004 | 検索の文で絞る | github | T:searchQuery |
| GH-032 | 全 GitHub の自分に関わるもの（役割のバッジ）・失敗した実行・プロジェクトの欄 | github | T:routes.githubMine,allGitHubModel |
| GH-005 | issue の本文と会話を見る | github | M |
| GH-006 | PR の会話とマージできるかを見る | github | M |
| GH-007 | PR の変更を木と差分で見る | github | M |
| GH-008 | PR のチェックの成否を見る | github | M |
| GH-009 | 本文の画像・#番号のリンクを開く | github | T:githubLinks |
| GH-011 | issue・PR を AI に渡す | github | M |
| GH-012 | レビューコメントで直す | github | M |
| GH-013 | 本文の選んだ文をチャットに追加する | github | M |
| GH-014 | チャットと issue・PR を結び付ける | github | M |

## 書く・PR・CI
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| GH-015 | コメントする・閉じる・開き直す | github | T:routes.github |
| GH-016 | ラベルを付け替える | github | M |
| GH-017 | 新しい issue を作る | github | M |
| GH-018 | 行にコメントしてレビューを送る | github | M |
| GH-019 | スレッドに返信・解決する | github | M |
| GH-020 | プッシュして PR を作る | github | T:routes.pulls |
| GH-021 | PR をマージする | github | M |
| GH-022 | PR をチェックアウトする | github | M |
| GH-023 | マージ・クローズを知らせて片付ける（別ウィンドウ・スマホからも。消している間は「片付け中」） | github | T:prWatch,routes.worktreePrs,prNoticeHostModel,prNotice,github/prCleanup |
| GH-024 | GitHub Actions の実行の一覧 | github | M |
| GH-025 | ジョブとステップを見る | github | M |
| GH-026 | ジョブのログを読む | github | M |
| GH-027 | 失敗したジョブ・すべてをやり直す | github | T:routes.ci |
| GH-028 | 落ちた CI のログを AI に渡す | github | M |
| GH-029 | 落ちたブランチの作業場所で直す | github | M |
| GH-030 | PR のチェックから CI のログを開く | github | M |
| GH-031 | CI の失敗を Mac の通知で知らせる | github | T:routes.ci,notifications/routes |
