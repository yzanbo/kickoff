import "./MobileSettings.css";
import { Smartphone } from "lucide-react";
import type { Device, PairingState } from "@shared/devices/types";
import { errorMessage } from "@shared/foundation/errors";
import { formatPairingCode } from "@shared/devices/pairing";
import { devicesApi } from "@/features/devices/ui/api";
import { errorText, useQuery } from "@/foundation/ui/query";
import { TICK_SECOND, useNow } from "@/foundation/ui/hooks/useNow";
import { formatDayTime, relativeTime } from "@/foundation/ui/lib/time";
import { saveSettings, useAppSettings } from "@/foundation/ui/settings/appSettings";
import { CommitInput } from "@/foundation/ui/kit/CommitInput";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Field } from "@/foundation/ui/kit/Field";
import { MobileSwitches } from "./MobileSwitches";
import { TailscaleGuide } from "./TailscaleGuide";
import { useMobilePairing } from "./useMobilePairing";
import { useMobileSwitches } from "./useMobileSwitches";
import { SettingsMark } from "@/features/settings/ui";
import { MOBILE_URL_ITEM_NAME, PAIRED_DEVICES_ITEM_NAME, PAIRING_ITEM_NAME, TAILSCALE_ITEM_NAME } from "@shared/devices/settingsNames";

/** 設定: スマホ連携（スマホからつなぐ・ログイン時に起動・つなぐ先の URL・端末をつなぐ（番号と QR・Mac で確かめる）・つないだ端末の一覧と取り消し） */
export function MobileSettings() {
  const settings = useAppSettings().data;
  const pairing = useMobilePairing();
  const switches = useMobileSwitches();
  const tailscale = useQuery("MobileSettings.tailscale", () => devicesApi("GET /api/tailscale"));
  if (!settings) return null;
  const off = !settings.mobile_enabled;
  const saveUrl = (url: string | null) =>
    void saveSettings({ mobile_url: url }).catch((e: unknown) => pairing.action.setError(errorMessage(e)));
  return (
    <section className="section">
      <h2>スマホ連携</h2>
      <p className="muted small">
        スマホから、この Mac の Kickoff のチャットを見る・送る・答えるための設定です。つないだ端末は、この Mac の Kickoff を丸ごと動かせる鍵を持ちます（AI に頼めば何でもできます）。なくしたら、すぐ取り消してください。
      </p>
      <MobileSwitches switches={switches} />
      <h3>{TAILSCALE_ITEM_NAME.label}</h3>
      {/* 見出しは目印の外に置く（光らせるのは目印の中の最初の要素なので、手順・一覧そのものを光らせる） */}
      <SettingsMark id={TAILSCALE_ITEM_NAME.id}>
        <TailscaleGuide status={tailscale.data ?? null} loading={tailscale.loading} error={errorText(tailscale.error)} mobileUrl={settings.mobile_url} onRecheck={tailscale.reload} onUseUrl={saveUrl} />
      </SettingsMark>
      <div className="form">
        <SettingsMark id={MOBILE_URL_ITEM_NAME.id}>
          <Field label={MOBILE_URL_ITEM_NAME.label} help="スマホから、この Mac の Kickoff に届く URL（Tailscale Serve の https://<Mac の名前>.ts.net など）。QR に入れます。空なら QR を出さず、番号だけを出します。">
            <CommitInput type="url" value={settings.mobile_url ?? ""} placeholder="https://mac.example.ts.net" onCommit={(v) => saveUrl(v || null)} />
          </Field>
        </SettingsMark>
      </div>
      <h3>{PAIRING_ITEM_NAME.label}</h3>
      <SettingsMark id={PAIRING_ITEM_NAME.id}>
        {off && <p className="muted small">「スマホからつなぐ」をオンにすると、端末をつなげます。</p>}
        {pairing.state && !off && <PairingPanel state={pairing.state} qr={pairing.qr} link={pairing.link} busy={pairing.action.busy !== null} onStart={pairing.start} onCancel={pairing.cancel} onApprove={pairing.approve} onDeny={pairing.deny} />}
      </SettingsMark>
      <ErrorText message={pairing.action.error} />
      <h3>{PAIRED_DEVICES_ITEM_NAME.label}</h3>
      <SettingsMark id={PAIRED_DEVICES_ITEM_NAME.id}>
        <DeviceList devices={pairing.devices} busy={pairing.action.busy !== null} onRevoke={pairing.revoke} />
      </SettingsMark>
    </section>
  );
}

interface PairingPanelProps {
  state: PairingState;
  qr: string | null;
  link: string | null;
  busy: boolean;
  onStart: () => void;
  onCancel: () => void;
  onApprove: (id: string) => void;
  onDeny: (id: string) => void;
}

/** 番号と QR・確かめを待っている頼み */
function PairingPanel({ state, qr, link, busy, onStart, onCancel, onApprove, onDeny }: PairingPanelProps) {
  const now = useNow(TICK_SECOND);
  if (state.request) {
    return (
      <div className="pairing-request card">
        <Smartphone size={18} aria-hidden />
        <div className="pairing-request-text">
          <strong>「{state.request.name}」をつなぎますか？</strong>
          <span className="muted small">
            いま QR・番号を読んだ端末か確かめてください。心当たりがなければ断ってください。つなぐと、この端末からチャットを送る・答える・止める・ターミナルを使うができます。自分の端末だけをつないでください。
          </span>
        </div>
        <button type="button" className="btn" disabled={busy} onClick={() => onDeny(state.request!.id)}>
          断る
        </button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onApprove(state.request!.id)}>
          つなぐ
        </button>
      </div>
    );
  }
  if (!state.code || !state.expires_at) {
    return (
      <div className="pairing-start card">
        <p className="muted small">押すと、5 分だけ使える番号（と、つなぐ先の URL があれば QR）を出します。スマホのアプリで読むと、この画面で確かめてからつなぎます。</p>
        <button type="button" className="btn" disabled={busy} onClick={onStart}>
          {PAIRING_ITEM_NAME.label}
        </button>
      </div>
    );
  }
  const left = Math.max(0, Math.round((Date.parse(state.expires_at) - now) / 1000));
  return (
    <div className="pairing-code card">
      {link ? qr ? <img className="pairing-qr" src={qr} alt="ペアリングの QR" /> : <div className="pairing-qr" aria-hidden /> : null}
      <div className="pairing-code-text">
        <span className="muted small">番号</span>
        <strong className="pairing-number">{formatPairingCode(state.code)}</strong>
        <span className="muted small">
          あと {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
          {!link && "（つなぐ先の URL がないので QR は出していません）"}
        </span>
        <div className="pairing-code-actions">
          <button type="button" className="btn" disabled={busy} onClick={onStart}>
            番号を出し直す
          </button>
          <button type="button" className="btn" disabled={busy} onClick={onCancel}>
            やめる
          </button>
        </div>
      </div>
    </div>
  );
}

interface DeviceListProps {
  devices: Device[];
  busy: boolean;
  onRevoke: (device: Device) => void;
}

/** つないだ端末の一覧（取り消すとすぐ使えなくなる） */
function DeviceList({ devices, busy, onRevoke }: DeviceListProps) {
  if (devices.length === 0) return <p className="muted small">まだ端末をつないでいません。</p>;
  return (
    <ul className="device-list">
      {devices.map((d) => (
        <li key={d.id} className="device-row">
          <Smartphone size={16} aria-hidden />
          <div className="device-row-text">
            <span>{d.name}</span>
            <span className="muted small">
              つないだ: {formatDayTime(d.created_at)}・最後に使った: {d.last_used_at ? relativeTime(d.last_used_at, { style: "ago" }) : "まだ"}
              {d.has_push && "・通知あり"}
            </span>
          </div>
          <button type="button" className="btn btn-danger" disabled={busy} onClick={() => onRevoke(d)}>
            取り消す
          </button>
        </li>
      ))}
    </ul>
  );
}
