# チャットの画面の店と操作（`features/chat/ui`）

チャットの店・操作と、AI のツールの開く頼みを画面で開くところ。

## 地図
- `store/`: 店・知っているチャット `knownChats.ts`・回答待ち `approvals.ts`・セレクター `defineChatSelector`
- `chatActions.ts`（アーカイブ・削除・移動）・キーの操作 `chatCommands.ts`・`closeChat.ts`・`places.ts`（右の欄・パネルの住所）
- `open/aiOpenRequests.ts`: AI の開く頼み（`open_view`）を、画面のいまの開き方で開く。開いた画面の中のもの（ファイル・差分・コミット・SQL の接続）は、持ち主の機能が登録先 `aiOpenRecents`（`open/aiOpenRecents.ts`）に形を登録し、頼んだチャットの作業場所と AI が開いた印を付けて ⌘K の最近開いたものに載せる（chat は形を知らない。共通のチャットのものは載せない。チャット・ノートは開く先が載せる）
