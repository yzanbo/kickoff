# スマホ連携（`features/devices`）

ペアリング・端末・Tailscale の案内・プッシュ。スマホのアプリは `mobile/AGENTS.md`。受け入れの一覧: `docs/features/mob.md`。

## 地図
- `core/auth.ts`（`deviceAuth`。土台の `@/foundation/core/http/caller.ts` の `DeviceAuth`）・`core/pairing.ts`・`core/token.ts`・`core/db/devices.ts`・`core/tailscale.ts`・`core/pushSink.ts`
- 端末に開く API: 取り決めの `access` と `@/foundation/core/http/deviceAccess.ts`。この機能のルートは `@shared/devices/contract.ts`
- `ui/statusBar/`（接続のチップ `ConnectionStatusBarItem`・`useConnectionNotice`・`connectionLabel.ts`）・`ui/settings/`・`ui/api.ts`・`ui/native.ts`

## 決まり
- 呼び主はトークンだけで決める（本体 = この Mac、端末 = hash で引いた端末、ほかは 401）。相手のアドレス・Tailscale の見出しは信じない。本体のトークンは画面の外に出さない。
- 端末に開く API は取り決めの `access` から作る（既定で閉じる）。つないだ端末はどれも同じことができる（できることの違いは持たない）。SSE も `access: "device"` の種類だけ届ける。
- スマホ連携がオフなら端末のトークンでも 403 `MOBILE_DISABLED`（つないでいる SSE も切る）。
- ペアリングの番号と頼みはメモリだけ。端末のトークンは表に hash だけを置き、1 回だけ渡す。頼んだ端末は、自分の鍵で頼みを取り下げられる（入れ違いに Mac で「つなぐ」を押していたら、作った端末も消す）。
- 同じプッシュの宛先は 1 台だけが持つ（`setPush`。同じスマホを登録し直すと、前の端末の分も届くため）。
- プッシュを送るかは notifications が決める（`pushSink` は見ている端末を飛ばす。`announce` は飛ばさない）。行き先がチャットでない（`project`・`ci`）なら、スマホは本体のチャットの一覧を開く。

## 落とし穴
- 取り消したら SSE とターミナルの WebSocket もすぐ切る。
- 接続のチップは、つながらないまま少し経ってから出す（一瞬の切断でちらつかせない）。
- テスト: `core/routes.test.ts`・`src/app/core/net/deviceAccess.test.ts`（記録 `device-routes.txt`）・`ui/statusBar/connectionLabel.test.ts`。
