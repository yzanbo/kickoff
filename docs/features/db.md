# DB DB・Docker・ポート

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## DB の接続・つなぎ方と守り・手順ノート
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| DB-001 | 接続を登録して試す（書きかけの間と、つながるか試している間は、外側を押しても・画面を替えても閉じない） | database | M |
| DB-002 | 共通の接続も写す・複製・消す | database | M |
| DB-003 | 接続する・切る（つないでいる途中に切る・タブを閉じる・接続を消すと、つなぐのやほかのタブの SQLite の文を待っている文も行の保存も流れない。流している文は、止める頼みが届いてから閉じる） | database | T:routes.databases,handlerCancel,database/service |
| DB-004 | プロジェクトから接続を取り込む | database | T:routes.databases |
| DB-005 | ワークツリーの SQLite を開く | database | T:routes.databases |
| DB-006 | 接続の並びを変える（一部） | database | M |
| DB-068 | 全 DB に共通とプロジェクトの接続を並べて操作する | database | T:routes.commonDb,allDbModel |
| DB-007 | SSH トンネルを通す | database | T:routes.databases |
| DB-008 | つなぐ前に準備のコマンドを流す | database | T:routes.databases |
| DB-009 | 環境ごとの色と書き込みの守り | database | M |
| DB-010 | 読み取り専用の接続で一時的に書く | database | M |
| DB-011 | パスワードをキーチェーンで暗号化する | database | T:secrets,routes.databases |
| DB-063 | キーチェーンで開けないパスワードをその場で聞く | database | M |
| DB-064 | 準備のコマンドを確かめて流し次に確かめる日を出す | database | M |
| DB-012 | 接続の手順ノートを作る・開く | database | M |
| DB-013 | つながらないときの案内 | database | M |
| DB-014 | 直し方を手順ノートに足す | database | M |

## 木と探す・テーブル・SQL・ER 図・AI と DB
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| DB-015 | ツールパネル・DB だけの別ウィンドウ・全 DB で開く | database | M |
| DB-016 | 木で DB・テーブル・列をたどる | database | E:db-table |
| DB-017 | テーブルをピン留めする | database | T:dbPins |
| DB-018 | テーブル・列を名前で探す | database | M |
| DB-019 | データを見て並べ替える（つなぎ先を編集したら読み直す） | database | E:db-table |
| DB-020 | 行を絞り込む | database | M |
| DB-021 | 外部キーで参照先の行へ移る | database | M |
| DB-022 | 行の詳細を縦に見る | database | M |
| DB-023 | 構造・DDL・関数の定義を見る | database | M |
| DB-024 | CSV・TSV・JSON で書き出す（テーブルのタブでは、主キーのない表・ビューでも長い値の全体が入る。読めなければファイルを作らない） | database | T:routes.dbTables,dbRowTools,M |
| DB-025 | 絞り込みのまま SQL のタブで開く | database | M |
| DB-026 | セルを直す・行を足す・消す（書いたあとにつなぎ先を編集したら、保存を断る） | database | T:tableEdits,M |
| DB-027 | CSV を取り込んで行を足す | database | M |
| DB-028 | SQL を書いて流す（標準入出力を使う `COPY` は流さず、理由を出す。書きかけは、打った直後に画面を切り替えても残り、タブを閉じたら消える） | database | T:sqlDrafts,dbTabClose,M |
| DB-029 | 文ごとの結果とメッセージを見る（裏で捨てた結果は、戻ると流し直す。途中で流した文は、いまの 1 文を待ってから送り、止めない。コミットしていない間は待つ） | database | T:sqlRunner,sqlRuns,sqlResultLabels,M |
| DB-030 | トランザクションをコミット・取り消す（変更が消えていた・DB が取り消したコミットは失敗にする。切断やデッドロックでトランザクションが終わったら知らせ、次の文を流さない。DB ワーカーが止まって消えたら知らせる） | database | T:database/service,handlerCancel,handlerTransaction,workerClient,sqlSessions,sqlRunner,M |
| DB-031 | 流す接続を替える（替えた・つなぎ先を編集したあとは、前の結果に「さらに読む」を出さず、流し直しもしない。「すべて流す」の途中に編集したら、残りの文は流さない） | database | T:runPlace,sqlRuns,sqlRunner,routes.dbSql,M |
| DB-032 | SQL の履歴から入れ直す | database | M |
| DB-065 | SQL の中を探す・置き換える（⌘F） | database | M |
| DB-033 | AI に SQL を書いてもらう | database | T:sqlAssist,routes.databases |
| DB-034 | ER 図を見る | database | M |
| DB-035 | ER 図を絞る・位置を覚える | database | M |
| DB-036 | Mermaid・SVG・PNG で書き出す | database | M |
| DB-037 | テーブル・ER 図について AI に聞く | database | M |
| DB-038 | チャットの AI が DB を読む | database | T:aiTools |
| DB-039 | AI に見せるかを接続ごとに決める | database | M |
| DB-040 | AI の SQL を承認カードで確かめる | database | M |
| DB-041 | AI の大きな結果を CSV に書き出す | database | T:csvExport |
| DB-042 | AI の SQL をツールパネルの DB の SQL のタブで開く | database | M |
| DB-043 | 見せない DB に AI が直接つなぐのを断る | database | T:hiddenDb |
| DB-069 | 共通の接続は共通のチャットの AI だけが使う | database | T:aiTools,database/tools,hiddenDb |

## Docker・ログ・ポート
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| DB-044 | compose のサービスの一覧 | docker | M |
| DB-045 | 止まったエンジンを起こす | docker | M |
| DB-046 | まとめて起動・停止・再起動する | docker | T:docker/actions,docker/routes |
| DB-047 | 片付け・作り直して起動する | docker | M |
| DB-048 | サービスごとに起動・停止・再開 | docker | M |
| DB-049 | 失敗をターミナルで流し直す | docker | M |
| DB-050 | 公開ポートをブラウザで開く | docker | M |
| DB-051 | コンテナのシェルを開く | docker | T:dockerView |
| DB-052 | 同じ組の名前を知らせる | docker | T:listing,docker/routes |
| DB-053 | DB のサービスを DB で開く | docker | M |
| DB-054 | 別の作業場所の Docker を止める前に聞く | docker | T:dockerGuard |
| DB-066 | 全 Docker に Mac 全体・プロジェクト・アーカイブと共通の compose を並べる | docker | T:routes.allDocker,allDockerModel |
| DB-067 | Kickoff の外のコンテナを起動・停止・片付け、ログを AI に渡す | docker | T:overview,routes.allDocker |
| DB-055 | ログを時刻順にまとめる | docker | T:docker/routes |
| DB-056 | ログを絞る・探す | docker | M |
| DB-057 | ログを AI に渡す | docker | M |
| DB-058 | ポートを使うプロセスを見る | ports | M |
| DB-059 | プロセスを止める | ports | T:ports/service,ports/routes |
| DB-060 | ポートをブラウザで開く | ports | M |
| DB-061 | ポートを取り合う相手を止めて起動する | docker | T:portConflict,docker/routes |
| DB-062 | Docker の外のポート占有を知らせる | docker | M |
