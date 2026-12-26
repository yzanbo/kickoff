// ストレージのルート（取り決め @shared/storage/contract.ts）
import { z } from "zod";
import { storageContract } from "@shared/storage/contract";
import { STORAGE_KIND_IDS, STORAGE_REMOVE_HOWS, type StorageCheckBody, type StorageKind, type StorageMeasureBody, type StorageRemoveBody } from "@shared/storage/types";
import type { Kernel } from "@/foundation/core/kernel";
import { implement, textParam } from "@/foundation/core/http/implement";
import { checkOf, detailOf, overviewOf, type StorageParts } from "./views";

const kindSchema = z.enum(STORAGE_KIND_IDS);
const targetSchema = z.object({ source: z.string().min(1), id: z.string().min(1) });
const MAX_TARGETS = 5000;
const measureSchema = z.object({ kinds: z.array(kindSchema).optional() }) satisfies z.ZodType<StorageMeasureBody>;
const checkSchema = z.object({ targets: z.array(targetSchema).min(1).max(MAX_TARGETS) }) satisfies z.ZodType<StorageCheckBody>;
const removeSchema = z.object({
  how: z.enum(STORAGE_REMOVE_HOWS),
  targets: z.array(targetSchema.extend({ label: z.string(), mark: z.string().nullable() })).min(1).max(MAX_TARGETS),
  options: z.array(z.string()),
}) satisfies z.ZodType<StorageRemoveBody>;

export function storageRoutes(k: Pick<Kernel, "bus">, parts: StorageParts) {
  const { sources, store, measurer, remover } = parts;
  return implement(storageContract, {
    context: { kind: textParam<StorageKind>(kindSchema) },
    "POST /api/storage/open": {
      run: () => {
        measurer.open();
        return overviewOf(parts);
      },
    },
    "GET /api/storage": { run: () => overviewOf(parts) },
    "POST /api/storage/measure": { body: measureSchema, run: ({ body: { kinds } }) => measurer.request(sources.all().filter((s) => !kinds || kinds.includes(s.kind))) },
    "GET /api/storage/kinds/:kind": { run: ({ kind }) => detailOf(parts, kind) },
    "POST /api/storage/check": { body: checkSchema, run: ({ body }) => checkOf(parts, body.targets) },
    "POST /api/storage/remove": {
      body: removeSchema,
      run: ({ body }) => {
        remover.remove(body);
        return overviewOf(parts);
      },
    },
    "POST /api/storage/notice/announce": {
      run: async () => {
        await remover.recovered();
        return { text: store.announce() };
      },
    },
    "POST /api/storage/notice/dismiss": {
      run: () => {
        store.saveNotice(null);
        k.bus.publish({ type: "storage" });
      },
    },
  });
}
