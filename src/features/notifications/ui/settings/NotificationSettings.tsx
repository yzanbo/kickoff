import "./NotificationSettings.css";
import { errorMessage } from "@shared/foundation/errors";
import { COLUMN_LOOKS } from "@shared/chat/stateLooks";
import { MENUBAR_COUNT_ORDER, MENUBAR_ORDER_LABELS, MENUBAR_ORDERS } from "@shared/notifications/menubar";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { ChoiceField } from "@/foundation/ui/kit/ChoiceField";
import { CheckField, Field } from "@/foundation/ui/kit/Field";
import { SettingsMark } from "@/features/settings/ui";
import { ResultMessage } from "@/foundation/ui/kit/SaveActions";
import { applySettings, useAppSettings } from "@/foundation/ui/settings/appSettings";
import { canNotify, notify, openNotificationSettings } from "@/features/notifications/ui/native";
import { toggleMenubarCount } from "./menubarSettingsModel";
import { DESKTOP_NOTIFY_ITEM_NAME, DOCK_BADGE_ITEM_NAME, MENUBAR_COUNTS_ITEM_NAME, MENUBAR_ORDER_ITEM_NAME, TEST_NOTIFY_ITEM_NAME } from "@shared/notifications/settingsNames";

/** 設定: チャットの完了・失敗・回答待ちの知らせ方（Mac の通知・Dock のアイコンの数・メニューバー。変えたらすぐ保存する） */
export function NotificationSettings() {
  const settings = useAppSettings().data;
  // テスト通知を送っている間と、その結果（届かなかったら理由。Mac の設定で許可していないときなど）
  const test = useAction<"send">();
  if (!settings) return null;
  const native = canNotify();
  const sendTest = async () => {
    if (!native) return;
    await test.run(
      "send",
      async () => {
        const result = await notify({ title: "Kickoff のテスト通知", body: "チャットの完了・失敗・回答待ちは、このように知らせます" })
          .catch((e: unknown) => ({ ok: false as const, error: errorMessage(e) }));
        if (!result.ok) throw new Error(`通知を出せませんでした（${result.error || "理由は不明"}）。Mac の通知の設定で Kickoff を許可してください`);
      },
      { done: "テスト通知を送りました。画面の右上に出ないときは、Mac の通知の設定で Kickoff を許可してください" },
    );
  };
  return (
    <section className="section">
      <h2>通知</h2>
      <div className="form">
        <SettingsMark id={DESKTOP_NOTIFY_ITEM_NAME.id}>
          <CheckField
            label={DESKTOP_NOTIFY_ITEM_NAME.label}
            help="チャットの完了・失敗・回答待ちを通知します。通知を押すと、そのチャットを開きます。Kickoff でそのチャットを見ているときは通知しません。"
            checked={settings.desktop_notifications}
            onChange={(on) => applySettings({ desktop_notifications: on })}
          />
        </SettingsMark>
        <SettingsMark id={DOCK_BADGE_ITEM_NAME.id}>
          <CheckField
            label={DOCK_BADGE_ITEM_NAME.label}
            help="作業中（左上）・回答待ち（右上）・未読（左下）のチャットの数を、Dock の Kickoff のアイコンの隅に、画面の状態と同じ色の丸で出します（アーカイブしたプロジェクト・チャットは数えません）。macOS の「アイコンにバッジを表示」の設定ではなく、ここで切り替えます。"
            checked={settings.dock_badge}
            onChange={(on) => applySettings({ dock_badge: on })}
          />
        </SettingsMark>
        {/* Mac の通知が届くかを試す・Mac の設定（許可・バナーか通知パネルか・音）を開く（デスクトップアプリだけ） */}
        {native && (
          <SettingsMark id={TEST_NOTIFY_ITEM_NAME.id}>
            <div className="notification-test">
              <button type="button" className="btn" disabled={test.busy !== null} onClick={() => void sendTest()}>
                {test.busy ? "送信中…" : TEST_NOTIFY_ITEM_NAME.label}
              </button>
              <button type="button" className="link-button" onClick={openNotificationSettings}>
                Mac の通知の設定を開く
              </button>
              <ResultMessage result={test.result} as="p" className="small" />
            </div>
          </SettingsMark>
        )}
      </div>
      <h3>メニューバー</h3>
      <div className="form">
        <SettingsMark id={MENUBAR_COUNTS_ITEM_NAME.id}>
          <Field
            label={MENUBAR_COUNTS_ITEM_NAME.label}
            as="div"
            help="選んだ状態のチャットの数を、メニューバーの Kickoff のアイコンの右に、状態の色で並べます。全部外すとアイコンのみになります（作業中・回答待ち・未読があることは、アイコンの隅の色の点でいつも分かります）。"
          >
            <div className="notification-menubar-counts" role="group" aria-label={MENUBAR_COUNTS_ITEM_NAME.label}>
              {MENUBAR_COUNT_ORDER.map((column) => (
                <CheckField
                  key={column}
                  label={COLUMN_LOOKS[column].label}
                  checked={settings.menubar_counts.includes(column)}
                  onChange={(on) => applySettings({ menubar_counts: toggleMenubarCount(settings.menubar_counts, column, on) })}
                />
              ))}
            </div>
          </Field>
        </SettingsMark>
        <SettingsMark id={MENUBAR_ORDER_ITEM_NAME.id}>
          <ChoiceField
            label={MENUBAR_ORDER_ITEM_NAME.label}
            help="メニューバーのアイコンを押したときのチャットの一覧を、状態ごと（作業中 → 回答待ち → 未読 → 失敗）か、プロジェクトごと（サイドバーと同じ並び）にまとめます。"
            value={settings.menubar_order}
            options={MENUBAR_ORDERS.map((order) => ({ value: order, label: MENUBAR_ORDER_LABELS[order] }))}
            onChange={(order) => applySettings({ menubar_order: order })}
          />
        </SettingsMark>
      </div>
    </section>
  );
}
