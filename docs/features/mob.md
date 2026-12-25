# MOB スマホ連携

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## つなぐ・端末・通知・Mac の常駐
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| MOB-001 | スマホからつなぐをオン・オフする | devices | M |
| MOB-002 | QR と番号でペアリングする | devices | T:devices/routes |
| MOB-003 | つなぐ頼みを Mac で確かめる | devices | M |
| MOB-004 | Tailscale Serve の始め方を案内する | devices | M |
| MOB-005 | Serve の URL をつなぐ先にする | devices | T:tailscale |
| MOB-006 | アプリと本体の版の違いを断る | 土台:shared | T:version |
| MOB-007 | つないだ端末の一覧を見る | devices | M |
| MOB-009 | 端末を取り消す | devices | T:devices/routes |
| MOB-010 | 端末に開く API を限る | 土台:core | M |
| MOB-013 | スマホにプッシュで知らせる | devices | T:push,notifications/routes |
| MOB-011 | ログイン時に起動する（ウィンドウも出す） | 土台:desktop | M |
| MOB-012 | 作業中は Mac を眠らせない | 土台:desktop | M |

## Android のアプリ・iPhone
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| MOB-014 | QR を読んで本体をつなぐ | mobile | T:lib/pairing,M |
| MOB-015 | いくつもの本体を切り替える | mobile | M |
| MOB-016 | チャットの一覧（並びはボードと同じ急ぎの順・先頭は共通・プロジェクトのグループの見出しで畳む） | mobile | T:lib/hostState,lib/closedGroups,lib/hostApi,M |
| MOB-017 | チャットを読む（子チャットのカード） | mobile | T:childCards |
| MOB-018 | 送る・伝える・止める | mobile | M |
| MOB-019 | 承認・質問に答える | mobile | M |
| MOB-020 | 新しいチャットを始める（上のボタンは共通・作成先を選び直す） | mobile | M |
| MOB-021 | ターミナルを使う（切れたら自動でつなぎ直す） | mobile | T:lib/terminalLink,M |
| MOB-022 | 裏から戻ったら抜けた分を取る | mobile | M |
| MOB-023 | APK を作って配る | mobile | M |
| MOB-024 | ノート・子チャット・添付を使う（一部） | 土台:core | M |
| MOB-025 | 実機で通して確かめる（一部） | mobile | M |
| MOB-027 | スマホで数式と図を描く | mobile | M |
| MOB-026 | iPhone のブラウザから使う（一部） | devices | T:devices/pairing |
| MOB-028 | PR の印から片付けのボトムシートを開く（1 回だけひとりでに開く・結果はプッシュ） | mobile | T:lib/prCleanup |
| MOB-031 | 作業場所を移す予約を見る・［移って始める］［やり直す］［送る］［やめる］［片付けずに外す］（予約する・移す先を直すのはパソコンだけ）。始まる前にやめた新しいチャットの書きかけは「新しいチャット」の欄に残す | mobile | T:reservationView,lib/drafts,M |
| MOB-029 | 入力欄の文を要約する | mobile | M |
| MOB-030 | タスクの完了待ちを見る（一覧は 2 行目に文、会話は名前の下の印から相手・状態・理由のシート。待ちを知らない本体では出ない） | mobile | T:chatWaits,M |
