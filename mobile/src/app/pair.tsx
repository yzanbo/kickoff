// 本体をつなぐ: Mac の画面の QR を読む（読めなければ URL と番号を打つ）→ 本体に頼む → Mac の画面で「つなぐ」を押すのを待つ →
// 端末のトークンを受け取って保管庫（Keystore）に置く
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Device from "expo-device";
import type { PairingClaimResult, PairingPollResult } from "@shared/devices/types";
import { hostNameOf } from "../lib/hosts";
import { claimPairing, normalizeHostUrl, parsePairingLink, pollPairing, waitForPairing, withdrawPairing, type PairingTarget } from "../lib/pairing";
import { useHosts } from "../state/hosts";
import { Button } from "../ui/Button";
import { ui } from "../ui/theme";

type Step = { kind: "scan" } | { kind: "waiting"; target: PairingTarget; claim: PairingClaimResult } | { kind: "done" };

export default function PairScreen() {
  const router = useRouter();
  const { registry, reload } = useHosts();
  const [permission, requestPermission] = useCameraPermissions();
  const [step, setStep] = useState<Step>({ kind: "scan" });
  const [error, setError] = useState<string | null>(null);
  const [manualUrl, setManualUrl] = useState("");
  const [manualCode, setManualCode] = useState("");
  const scanned = useRef(false);
  const [paused, setPaused] = useState(false);

  // 読み取りの画面に戻す。カメラは止めておき、押してから読む（写ったままの同じ QR で、すぐ頼み直さないように）
  const backToScan = (message: string | null) => {
    setPaused(true);
    setStep({ kind: "scan" });
    setError(message);
  };
  const scanAgain = () => {
    scanned.current = false;
    setPaused(false);
    setError(null);
  };

  const claim = async (target: PairingTarget) => {
    setError(null);
    try {
      const name = Device.deviceName ?? Device.modelName ?? "Android";
      setStep({ kind: "waiting", target, claim: await claimPairing(target, name) });
    } catch (e) {
      backToScan(e instanceof Error ? e.message : String(e));
    }
  };

  const settle = useEffectEvent(async (url: string, result: Exclude<PairingPollResult, { status: "pending" }>) => {
    if (result.status !== "approved") return backToScan(result.status === "denied" ? "Mac の画面で断られました" : "期限が切れました。Mac の画面で番号を出し直してください");
    try {
      await registry.add({ host_id: result.host_id, url, name: hostNameOf(url), device_id: result.device_id, paired_at: new Date().toISOString() }, result.token);
    } catch (e) {
      return backToScan(`登録を保存できませんでした。Mac の画面で番号を出し直してください（${e instanceof Error ? e.message : String(e)}）`);
    }
    await reload().catch(() => {});
    setStep({ kind: "done" });
    router.replace(`/${encodeURIComponent(result.host_id)}`);
  });
  // Mac の画面で答えるまで、少しずつ聞く。その前に「やめる」を押した・画面を離れたら、頼みを取り下げる
  useEffect(() => {
    if (step.kind !== "waiting") return;
    const { target, claim } = step;
    return waitForPairing(() => pollPairing(target.url, claim), setError, (result) => void settle(target.url, result), () => void withdrawPairing(target.url, claim));
  }, [step]);

  if (step.kind === "waiting") {
    return (
      <View style={[ui.screen, ui.pad]}>
        <Text style={ui.title}>Mac の画面で「つなぐ」を押してください</Text>
        <Text style={ui.muted}>Mac の Kickoff の設定の「スマホ連携」に「この端末をつなぎますか」が出ています。</Text>
        {error && <Text style={ui.error}>{error}</Text>}
        <Button label="やめる" onPress={() => backToScan(null)} />
      </View>
    );
  }

  const manual = () => {
    const url = normalizeHostUrl(manualUrl);
    const code = manualCode.replace(/\D/g, "");
    if (!url) return setError("つなぐ先の URL は https:// の URL を入れてください（Tailscale Serve の https://<Mac の名前>.ts.net）");
    if (code.length !== 6) return setError("番号は 6 桁です");
    void claim({ url, code, host_id: null });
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
                    void claim(target);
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
