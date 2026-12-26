// 本体をつなぐ: Mac の画面の QR を読む（読めなければ URL と番号を打つ）→ 本体に頼む → Mac の画面で「つなぐ」を押すのを待つ →
// 端末のトークンを受け取って保管庫（Keystore）に置く
import { useEffect, useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Device from "expo-device";
import { hostNameOf } from "../lib/hosts";
import { claimPairing, normalizeHostUrl, parsePairingLink, pollPairing, withdrawPairing, type PairingTarget } from "../lib/pairing";
import { startPairing } from "../lib/pairingFlow";
import { useHosts } from "../state/hosts";
import { Button } from "../ui/Button";
import { ui } from "../ui/theme";

/** 読み取る → 本体に頼んで答えを待つ → Mac の画面で「つなぐ」を押すのを待つ */
type Step = "scan" | "claiming" | "waiting";

export default function PairScreen() {
  const router = useRouter();
  const { registry, reload } = useHosts();
  const [permission, requestPermission] = useCameraPermissions();
  const [step, setStep] = useState<Step>("scan");
  const [error, setError] = useState<string | null>(null);
  const [manualUrl, setManualUrl] = useState("");
  const [manualCode, setManualCode] = useState("");
  const scanned = useRef(false);
  const [paused, setPaused] = useState(false);

  /** つないでいる途中の流れをやめる関数（つないでいなければ null。続けて押しても、頼むのは 1 回だけ） */
  const pairing = useRef<(() => void) | null>(null);

  // 読み取りの画面に戻す。カメラは止めておき、押してから読む（写ったままの同じ QR で、すぐ頼み直さないように）
  const backToScan = (message: string | null) => {
    pairing.current = null;
    setPaused(true);
    setStep("scan");
    setError(message);
  };
  const scanAgain = () => {
    scanned.current = false;
    setPaused(false);
    setError(null);
  };

  const connect = (target: PairingTarget) => {
    if (pairing.current) return;
    setError(null);
    setStep("claiming");
    const { url } = target;
    pairing.current = startPairing(
      {
        claim: () => claimPairing(target, Device.deviceName ?? Device.modelName ?? "Android"),
        poll: (claim) => pollPairing(url, claim),
        withdraw: (claim) => void withdrawPairing(url, claim),
        save: async (r) => {
          await registry.add({ host_id: r.host_id, url, name: hostNameOf(url), device_id: r.device_id, paired_at: new Date().toISOString() }, r.token);
          await reload().catch(() => {});
        },
      },
      {
        claimed: () => setStep("waiting"),
        told: setError,
        failed: backToScan,
        done: (hostId) => router.replace(`/${encodeURIComponent(hostId)}`),
      },
    );
  };
  const giveUp = () => {
    pairing.current?.();
    backToScan(null);
  };
  // 画面を離れたら、頼みも取り下げる
  useEffect(() => () => pairing.current?.(), []);

  if (step !== "scan") {
    return (
      <View style={[ui.screen, ui.pad]}>
        <Text style={ui.title}>{step === "claiming" ? "Mac に頼んでいます…" : "Mac の画面で「つなぐ」を押してください"}</Text>
        {step === "waiting" && <Text style={ui.muted}>Mac の Kickoff の設定の「スマホ連携」に「この端末をつなぎますか」が出ています。</Text>}
        {error && <Text style={ui.error}>{error}</Text>}
        <Button label="やめる" onPress={giveUp} />
      </View>
    );
  }

  const manual = () => {
    const url = normalizeHostUrl(manualUrl);
    const code = manualCode.replace(/\D/g, "");
    if (!url) return setError("つなぐ先の URL は https:// の URL を入れてください（Tailscale Serve の https://<Mac の名前>.ts.net）");
    if (code.length !== 6) return setError("番号は 6 桁です");
    connect({ url, code, host_id: null });
  };

  return (
    <View style={[ui.screen, ui.pad]}>
      <Text style={ui.muted}>Mac の Kickoff の設定の「スマホ連携」で「端末をつなぐ」を押し、出た QR を読みます。</Text>
      {paused ? (
        <Button label="もう一度読み取る" onPress={scanAgain} />
      ) : permission?.granted ? (
        <View style={{ height: 280, borderRadius: 12, overflow: "hidden" }}>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={
              scanned.current
                ? undefined
                : ({ data }) => {
                    // 同じ QR を続けて読んでも、頼むのは 1 回だけ
                    if (scanned.current) return;
                    const target = parsePairingLink(data);
                    if (!target) return setError("Kickoff の QR ではありません");
                    scanned.current = true;
                    connect(target);
                  }
            }
          />
        </View>
      ) : (
        <Button primary label="カメラを使う" onPress={() => void requestPermission()} />
      )}
      {error && <Text style={ui.error}>{error}</Text>}
      <Text style={[ui.muted, { marginTop: 8 }]}>読めないときは、つなぐ先の URL と番号を打ちます。</Text>
      <TextInput style={ui.input} placeholder="https://mac.tailnet.ts.net" placeholderTextColor="#666" autoCapitalize="none" autoCorrect={false} keyboardType="url" value={manualUrl} onChangeText={setManualUrl} />
      <TextInput style={ui.input} placeholder="番号（6 桁）" placeholderTextColor="#666" keyboardType="number-pad" value={manualCode} onChangeText={setManualCode} />
      <Button label="この番号でつなぐ" onPress={manual} />
    </View>
  );
}
