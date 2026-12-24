# SUB サブエージェント・子チャット

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## サブエージェント・子チャット・親に渡す
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| SUB-001 | カード（Gemini・Codex も思考・発言・ツール・報告・入れ子） | subagents | T:gemini/tools,gemini/subagents,codex/subagents,M |
| SUB-002 | 「サブエージェント n 件」のピルと一覧 | subagents | M |
| SUB-003 | 右の欄・別ウィンドウで見る | conversation | M |
| SUB-004 | 状態・入れ子・色で見分ける | subagents | T:subagentTree |
| SUB-005 | メインエージェント経由で伝える | subagents | M |
| SUB-006 | サブエージェントのことを子チャットで聞く | childChats | M |
| SUB-007 | 止まったサブエージェントを再開・やり直す | subagents | M |
| SUB-008 | 動きのないサブエージェントを止める | subagents | M |
| SUB-029 | ワークフローの様子を 1 行の記録に残し、途中で止まったことも分かる | chat | T:workflows,workflowRecorder,runner.workflows |
| SUB-030 | 途中で止まったワークフローを、お知らせに残し、続きからの再開を頼む（［再開］・再試行・通信が戻った・使用枠・起動時の確かめ） | chat | T:workflows,routes.workflowResume |
| SUB-031 | ワークフローの進み（終わった数・段階・中のサブエージェント）を裏の作業の一覧に、終わりを流れに 1 行（内訳つき）出し、やり残しは［再開］で続きから頼む。1 件だけ止める前に確かめる | conversation | T:workflowTexts,workflows,backgroundText,timelineItems,M |
| SUB-009 | 届かなかった報告を次の指示に添える | subagents | T:reports |
| SUB-010 | 裏で動いたものの終わりを 1 行で出す | subagents | M |
| SUB-011 | 選んだ文・発言を新しい子チャットで聞く | conversation | M |
| SUB-012 | 子チャットを作成する（右クリック・＋） | chatList | M |
| SUB-013 | 送信ボタンの右のボタンから新しい子チャットに送る | conversation | M |
| SUB-014 | 親の会話を引き継ぐか選ぶ | childChats | M |
| SUB-015 | 引き継いで開く（聞かずに作る） | childChats | M |
| SUB-016 | 親子の関係を AI に伝える | childChats | T:context |
| SUB-017 | 子チャットを流れの中・右の欄・別ウィンドウで開く | chat | M |
| SUB-018 | 系譜の行に親までの道筋と深さ | childChats | M |
| SUB-019 | 聞いた記録の下に子チャットのカード | conversation | T:childCardHosts,cardModel,runSpec |
| SUB-020 | 「子チャット n 件」のピル・一覧と回答待ちの知らせ | childChats | T:calls |
| SUB-021 | タブ・一覧に子チャットの印と深さのバッジ | childChats | M |
| SUB-022 | サイドバーの親の下に子チャット | sidebar | M |
| SUB-023 | 子孫ごとアーカイブ・移す・消す | chat | M |
| SUB-024 | 子チャットを親から外す（親なし・先祖の子に。選んだ複数も、確かめ 1 回で。アーカイブ済みをグループ・一覧へ落としたら、一緒に戻す） | childChats | T:routes.childHandoff,detachChild,childRowDrop,rowDropModel,useChatRowReorder,dropActions,E:sidebar-archived-child-drop,M |
| SUB-025 | 答え・まとめを親チャットに渡す | childChats | T:routes.childHandoff |
| SUB-028 | 出どころのチップと、渡したことの印 | childChats | M |
