// projectTrust がプロジェクトの設定（設定の節 scope: "project"）に出す節: 信頼（状態・取り消す・覚えた MCP の答え・見つけたもの。共通は信頼を決めないので出さない）と、節が自分で描く項目
import { ShieldCheck } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { TrustSection } from "./TrustSection";
import { TRUST_DRAWN_ITEMS, TRUST_SECTION_NAME } from "@shared/projectTrust/settingsNames";

export const projectTrustSection: SettingsSectionDef = { ...TRUST_SECTION_NAME, icon: ShieldCheck, order: 35, Component: TrustSection };
export const projectTrustItems = drawnSettingsItems(TRUST_DRAWN_ITEMS);
