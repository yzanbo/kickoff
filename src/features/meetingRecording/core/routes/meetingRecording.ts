// 会議の録音のルート（取り決めは @shared/meetingRecording/contract.ts）
import { z } from "zod";
import { PRIVACY_PANES, type PrivacyPane } from "@shared/meetingRecording/alerts";
import { meetingRecordingContract } from "@shared/meetingRecording/contract";
import type { MeetingNoteOp } from "@shared/meetingRecording/noteOps";
import type { MeetingRecordingApp, MeetingRecordingSpeakers, MeetingRecordingSummary } from "@shared/meetingRecording/types";
import { NOTE_AREAS } from "@shared/notes/areas";
import { idParam, implement } from "@/foundation/core/http/implement";
import type { RecordingSession } from "../service";
import type { RecordingRow } from "../store";

const projectId = z.number().int().positive();
const placeSchema = z.discriminatedUnion("kind", [z.object({ kind: z.enum(["notes", "hidden"]), project_id: projectId }), z.object({ kind: z.literal("common") })]);
const sourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("all") }),
  z.object({ kind: z.literal("app"), bundle_id: z.string().trim().min(1).max(300), name: z.string().trim().min(1).max(200) }),
]);
/** 1 つの側で分けられる人数（pyannote に渡す。多すぎる数は取り違えのもと） */
const countSchema = z.number().int().min(1).max(20).nullable();

export interface MeetingRecordingRouteDeps {
  session: RecordingSession;
  get(id: number): RecordingRow | null;
  apps(): Promise<{ apps: MeetingRecordingApp[] }>;
  ofNote(q: { project_id: number; area: (typeof NOTE_AREAS)[number]; path: string }): { recording: MeetingRecordingSummary | null; earlier: MeetingRecordingSummary[] };
  ofAudio(q: { project_id: number; area: (typeof NOTE_AREAS)[number]; path: string }): { note_path: string | null };
  setNames(row: RecordingRow, names: Record<string, string>): Promise<MeetingRecordingSpeakers>;
  rediarize(row: RecordingRow, counts: { mic: number | null; app: number | null }): MeetingRecordingSummary;
  retranscribe(row: RecordingRow): MeetingRecordingSummary;
  openPrivacy(pane: PrivacyPane): void;
  summarize(row: RecordingRow): MeetingRecordingSummary;
  settled(body: { project_id: number; area: (typeof NOTE_AREAS)[number]; path: string; fingerprint: string | null }): void;
  opsAfter(q: { project_id: number; area: (typeof NOTE_AREAS)[number]; path: string; fingerprint: string }): { ops: MeetingNoteOp[] | null; to: string | null };
}

export function meetingRecordingRoutes(d: MeetingRecordingRouteDeps) {
  return implement(meetingRecordingContract, {
    context: { recordingId: idParam((id) => d.get(id) ?? undefined, "会議の録音が見つかりません") },
    "GET /api/meeting-recording": { run: () => d.session.status() },
    "POST /api/meeting-recording/start": { body: z.object({ place: placeSchema, source: sourceSchema }), run: ({ body }) => d.session.start(body) },
    "POST /api/meeting-recording/stop": { run: () => d.session.stop() },
    "POST /api/meeting-recording/continue": { run: () => d.session.continueRecording() },
    "GET /api/meeting-recording/apps": { run: () => d.apps() },
    "POST /api/meeting-recording/open-privacy": { body: z.object({ pane: z.enum(PRIVACY_PANES) }), run: ({ body }) => d.openPrivacy(body.pane) },
    "GET /api/meeting-recording/of-note": {
      query: z.object({ project_id: z.coerce.number().int().positive(), area: z.enum(NOTE_AREAS), path: z.string().min(1).max(1000) }),
      run: ({ query }) => d.ofNote(query),
    },
    "GET /api/meeting-recording/of-audio": {
      query: z.object({ project_id: z.coerce.number().int().positive(), area: z.enum(NOTE_AREAS), path: z.string().min(1).max(1000) }),
      run: ({ query }) => d.ofAudio(query),
    },
    "GET /api/meeting-recording/ops-after": {
      query: z.object({ project_id: z.coerce.number().int().positive(), area: z.enum(NOTE_AREAS), path: z.string().min(1).max(1000), fingerprint: z.string().min(1).max(200) }),
      run: ({ query }) => d.opsAfter(query),
    },
    "GET /api/meeting-recordings/:recordingId": { run: ({ recordingId }) => d.summarize(recordingId) },
    "POST /api/meeting-recordings/:recordingId/continuation": { run: ({ recordingId }) => d.session.continueInNote(recordingId) },
    "POST /api/meeting-recordings/:recordingId/retranscribe": { run: ({ recordingId }) => d.retranscribe(recordingId) },
    "PUT /api/meeting-recordings/:recordingId/speakers": {
      body: z.object({ names: z.record(z.string().max(100), z.string().max(100)) }),
      run: ({ recordingId, body }) => d.setNames(recordingId, body.names),
    },
    "POST /api/meeting-recordings/:recordingId/diarize": {
      body: z.object({ counts: z.object({ mic: countSchema, app: countSchema }) }),
      run: ({ recordingId, body }) => d.rediarize(recordingId, body.counts),
    },
    "POST /api/meeting-recording/note-settled": {
      body: z.object({ project_id: projectId, area: z.enum(NOTE_AREAS), path: z.string().min(1).max(1000), fingerprint: z.string().min(1).nullable() }),
      run: ({ body }) => d.settled(body),
    },
  });
}
