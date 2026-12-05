// 端末のトークンから呼び主を決める認証（土台の DeviceAuth の実装）。端末は devices の店（トークンは hash で引く）、スマホ連携のオンは設定
import type { DeviceAuth } from "@/foundation/core/http/auth";
import type { Kernel } from "@/foundation/core/kernel";
import type { DeviceStore } from "./db/devices";

export function deviceAuth(store: { devices: DeviceStore; settings: Kernel["settings"] }): DeviceAuth {
  return {
    authenticate: (token) => {
      const device = store.devices.byToken(token);
      if (!device) return null;
      if (!store.settings.get().mobile_enabled) return "mobile_disabled";
      return { kind: "device", deviceId: device.id, readOnly: device.access !== "full" };
    },
    touched: (deviceId) => store.devices.touch(deviceId),
    alive: (deviceId) => store.settings.get().mobile_enabled && store.devices.get(deviceId) !== null,
  };
}
