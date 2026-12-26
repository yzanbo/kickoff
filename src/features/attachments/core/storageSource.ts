// 添付の使用容量（設定の「ストレージ」。見るだけ。チャットを本当に消すと、使わなくなった分が片付く）
import { MEASURE_COST, measurePlaces, type StorageSource } from "@/features/storage/core/index";

export const uploadStorageSource = (dir: string): StorageSource => ({ id: "attachments.uploads", kind: "uploads", cost: MEASURE_COST.data, ...measurePlaces(() => ({ all: [dir] })) });
