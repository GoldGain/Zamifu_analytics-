import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  assertFreshSignature, normalizeSignature, signatureHash, signatureScore,
  signatureSvg, SignatureError, SIGNATURE_THRESHOLD, type SignatureTemplate,
} from "./signature.ts";

// Keep this copy/version identical to staff_attendance_save_enrollment and the UI.
export const CONSENT_VERSION = "staff-attendance-v1-2026-11-28";
export const CONSENT_TEXT = "I consent to Zamifu Analytics storing my facial image and signature data for the sole purpose of staff attendance verification. This data will only be reviewed by authorized School Admins.";
const BUCKET = "staff-attendance-biometric";
const TRACKED_ROLES = ["teacher", "school_admin", "bursar", "store_keeper"];
const BATCH_SIZE = 100;
const MAX_REQUEST_BYTES = 6_500_000;
const MAX_JPEG_BYTES = 4_194_304;
const ENROLLMENT_SELECT = "school_id,user_id,consent_version,consented_at,face_path,face_enrolled_at,face_expires_at,signature_path,signature_template,signature_hash,last_signature_hash,signature_enrolled_at,signature_expires_at";
const RECORD_SELECT = "id,school_id,user_id,date,clock_in_time,clock_out_time,clock_in_lat,clock_in_lng,clock_in_accuracy,clock_in_distance,clock_out_lat,clock_out_lng,clock_out_accuracy,clock_out_distance,status,method,overridden_by,override_reason,overridden_at,notes,created_at,updated_at";
type Mode = "face" | "signature" | "both";
interface Enrollment {
  school_id: string; user_id: string; consent_version: string; consented_at: string;
  face_path: string | null; face_enrolled_at: string | null; face_expires_at: string | null;
  signature_path: string | null; signature_template: SignatureTemplate | null;
  signature_hash: string | null; last_signature_hash: string | null;
  signature_enrolled_at: string | null; signature_expires_at: string | null;
}
interface Context {
  admin: SupabaseClient; userClient: SupabaseClient; userId: string; schoolId: string;
  role: string; mode: Mode; enabled: boolean;
}
class HttpError extends Error {
  constructor(message: string, public code: string, public status = 400) { super(message); }
}
function fail(message: string, code: string, status = 400): never { throw new HttpError(message, code, status); }
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const hasFace = (mode: Mode) => mode === "face" || mode === "both";
const hasSignature = (mode: Mode) => mode === "signature" || mode === "both";
const fresh = (expiry: string | null | undefined) => !!expiry && Date.parse(expiry) > Date.now();

function checkDb(error: { message?: string; code?: string } | null, operation: string): void {
  if (!error) return;
  if (error.code === "23505") fail("You have already checked in today.", "ALREADY_CLOCKED_IN", 409);
  const match = error.message?.match(/STAFF_ATTENDANCE:([A-Z_]+)/);
  if (match) {
    const messages: Record<string, string> = {
      OUT_OF_RANGE: "You must be within your school's attendance radius.",
      OUTSIDE_WINDOW: "Attendance is outside the school's configured check-in window.",
      NOT_CONFIGURED: "Your school has not configured attendance location settings.",
      MODE_MISMATCH: "Attendance security settings changed. Refresh and try again.",
      SIGNATURE_REPLAY: "Draw a fresh signature; saved signatures cannot be replayed.",
      CONSENT_REQUIRED: "Please give consent and enrol before checking in.",
      FACE_ENROLLMENT_REQUIRED: "Your selfie enrollment expired or changed. Please enrol again.",
      SIGNATURE_ENROLLMENT_REQUIRED: "Your signature enrollment expired or changed. Please enrol again.",
      VERIFIED_EVIDENCE_REQUIRED: "Attendance evidence expired or is unavailable. Capture fresh evidence.",
      INACTIVE_SCHOOL: "Your school is inactive or staff attendance is disabled.",
      INACTIVE_STAFF: "An active staff account in this school is required.",
    };
    fail(messages[match[1]] || "Attendance authorization failed.", match[1], 403);
  }
  // Never return raw database/storage errors: they may contain paths or secrets.
  throw new HttpError(`${operation} failed. Please try again.`, "SERVER_ERROR", 500);
}

function cors(req: Request): Headers {
  const headers = new Headers({
    "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Max-Age": "600",
  });
  const allowed = new Set(["https://zamifu.company"]);
  // Explicit exact origins only; no wildcard or suffix matching, including localhost.
  for (const origin of (Deno.env.get("ATTENDANCE_ALLOWED_ORIGINS") || "").split(",")) {
    const value = origin.trim();
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.origin === value && (url.protocol === "https:" ||
        (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) allowed.add(value);
    } catch { /* Invalid env origin is not allowed. */ }
  }
  const origin = req.headers.get("Origin");
  if (origin && !allowed.has(origin)) fail("This origin is not permitted.", "ORIGIN_NOT_ALLOWED", 403);
  if (origin) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  const contentLength = Number(req.headers.get("Content-Length") || 0);
  if (contentLength > MAX_REQUEST_BYTES) fail("Request is too large.", "REQUEST_TOO_LARGE", 413);
  if (!req.body) fail("A JSON request body is required.", "INVALID_REQUEST");
  const reader = req.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_REQUEST_BYTES) { await reader.cancel(); fail("Request is too large.", "REQUEST_TOO_LARGE", 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const buffer = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length; }
  try {
    const body = JSON.parse(new TextDecoder().decode(buffer));
    if (!body || typeof body !== "object" || Array.isArray(body)) fail("A JSON object is required.", "INVALID_REQUEST");
    return body;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    fail("Invalid JSON request.", "INVALID_REQUEST");
  }
}

/** JPEG only, bounded bytes and dimensions; client file/path/SVG inputs are never accepted. */
function jpegBytes(value: unknown): Uint8Array {
  if (typeof value !== "string" || !value.startsWith("data:image/jpeg;base64,")) fail("Capture a JPEG selfie.", "INVALID_SELFIE");
  const encoded = value.slice("data:image/jpeg;base64,".length);
  if (encoded.length > Math.ceil(MAX_JPEG_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) fail("Invalid or oversized JPEG selfie.", "INVALID_SELFIE");
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0)); } catch { fail("Invalid JPEG encoding.", "INVALID_SELFIE"); }
  if (bytes.length < 100 || bytes.length > MAX_JPEG_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) fail("Invalid JPEG image.", "INVALID_SELFIE");
  let offset = 2, dimensionsFound = false;
  while (offset + 4 < bytes.length) {
    if (bytes[offset++] !== 0xff) break;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = bytes[offset] * 256 + bytes[offset + 1];
    if (length < 2 || offset + length > bytes.length) fail("Invalid JPEG structure.", "INVALID_SELFIE");
    if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
      if (length < 8) fail("Invalid JPEG dimensions.", "INVALID_SELFIE");
      const height = bytes[offset + 3] * 256 + bytes[offset + 4], width = bytes[offset + 5] * 256 + bytes[offset + 6];
      if (width < 64 || height < 64 || width > 4096 || height > 4096) fail("Selfie dimensions must be 64–4096 pixels.", "INVALID_SELFIE");
      dimensionsFound = true;
    }
    offset += length;
  }
  if (!dimensionsFound) fail("JPEG dimensions could not be verified.", "INVALID_SELFIE");
  return bytes;
}

async function getEnrollment(ctx: Context): Promise<Enrollment | null> {
  const { data, error } = await ctx.admin.from("staff_attendance_enrollments").select(ENROLLMENT_SELECT)
    .eq("school_id", ctx.schoolId).eq("user_id", ctx.userId).maybeSingle();
  checkDb(error, "Enrollment lookup");
  return data as Enrollment | null;
}
function statusFor(mode: Mode, enrollment: Enrollment | null) {
  return {
    mode, consented: !!enrollment?.consented_at && enrollment.consent_version === CONSENT_VERSION,
    faceEnrolled: !!enrollment?.face_path && fresh(enrollment.face_expires_at),
    signatureEnrolled: !!enrollment?.signature_template && fresh(enrollment.signature_expires_at),
    faceExpiresAt: enrollment?.face_expires_at || null,
    signatureExpiresAt: enrollment?.signature_expires_at || null,
  };
}

/** Journal before every upload; queue survives process death and partial failures. */
async function upload(ctx: Context, purpose: "enrollment" | "evidence", id: string, kind: "selfie" | "signature", data: Uint8Array | string): Promise<string> {
  const extension = kind === "selfie" ? "jpg" : "svg";
  const path = `${ctx.schoolId}/${ctx.userId}/${purpose}/${id}/${kind}.${extension}`;
  const { error: journalError } = await ctx.admin.from("staff_attendance_deletion_queue").insert({ path, reason: "orphan_upload" });
  checkDb(journalError, "Upload journaling");
  const { error } = await ctx.admin.storage.from(BUCKET).upload(path, data, {
    contentType: kind === "selfie" ? "image/jpeg" : "image/svg+xml", upsert: false, cacheControl: "0",
  });
  checkDb(error, "Evidence upload");
  return path;
}
async function clearJournal(admin: SupabaseClient, paths: (string | null)[]): Promise<void> {
  const values = paths.filter((p): p is string => !!p);
  if (!values.length) return;
  const { error } = await admin.from("staff_attendance_deletion_queue").delete().in("path", values);
  checkDb(error, "Upload journal clearing");
}
async function removeFiles(admin: SupabaseClient, paths: (string | null)[]): Promise<number> {
  const values = [...new Set(paths.filter((p): p is string => !!p))];
  if (!values.length) return 0;
  // Storage API, never direct DELETE FROM storage.objects (which leaks real files).
  const { error } = await admin.storage.from(BUCKET).remove(values);
  checkDb(error, "Private file deletion");
  return values.length;
}

async function enroll(ctx: Context, body: Record<string, unknown>) {
  if (body.consent !== true) fail("Explicit consent is required to enrol.", "CONSENT_REQUIRED");
  const hasSelfie = body.selfie !== undefined, hasDraw = body.signature !== undefined;
  if (!hasSelfie && !hasDraw) fail("Capture a selfie and/or draw a signature to enrol.", "EVIDENCE_REQUIRED");
  const image = hasSelfie ? jpegBytes(body.selfie) : null;
  const template = hasDraw ? normalizeSignature(body.signature) : null;
  const hash = hasDraw ? await signatureHash(body.signature) : null;
  const previous = await getEnrollment(ctx);
  if (hash) assertFreshSignature(hash, previous?.signature_hash || null, previous?.last_signature_hash || null);
  const id = crypto.randomUUID(), uploaded: string[] = [];
  let committed = false;
  try {
    const facePath = image ? await upload(ctx, "enrollment", id, "selfie", image) : null;
    if (facePath) uploaded.push(facePath);
    const signaturePath = template ? await upload(ctx, "enrollment", id, "signature", signatureSvg(template)) : null;
    if (signaturePath) uploaded.push(signaturePath);
    const { error } = await ctx.admin.rpc("staff_attendance_save_enrollment", {
      p_school_id: ctx.schoolId, p_user_id: ctx.userId, p_face_path: facePath,
      p_signature_path: signaturePath, p_signature_template: template, p_signature_hash: hash,
    });
    checkDb(error, "Enrollment saving"); committed = true;
    // Old modality files are already durably queued by the database trigger.
    await clearJournal(ctx.admin, uploaded);
    return statusFor(ctx.mode, await getEnrollment(ctx));
  } catch (error) {
    if (!committed) {
      // A lost RPC response does not prove rollback. Never remove a master that
      // the database already committed; leave uncertain paths for queue cleanup.
      try {
        const current = await getEnrollment(ctx);
        const orphanPaths = uploaded.filter(path => path !== current?.face_path && path !== current?.signature_path);
        await removeFiles(ctx.admin, orphanPaths);
        await clearJournal(ctx.admin, orphanPaths);
      } catch { /* durable journal checks live references before retrying */ }
    }
    throw error;
  }
}

async function checkIn(ctx: Context, body: Record<string, unknown>) {
  if (!ctx.enabled) fail("Staff attendance is disabled for this school.", "ATTENDANCE_DISABLED", 403);
  // Never let an old/tampered client select a weaker verification mode.
  if (body.mode !== ctx.mode) fail("Attendance security settings changed. Refresh and try again.", "MODE_MISMATCH", 409);
  const { lat, lng, accuracy } = body;
  if (typeof lat !== "number" || !Number.isFinite(lat) || lat < -90 || lat > 90 ||
      typeof lng !== "number" || !Number.isFinite(lng) || lng < -180 || lng > 180 ||
      typeof accuracy !== "number" || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100000) {
    fail("Fresh finite latitude, longitude and location accuracy are required.", "INVALID_LOCATION");
  }
  const enrollment = await getEnrollment(ctx), status = statusFor(ctx.mode, enrollment);
  if (!enrollment || !status.consented) fail("Consent and enrollment are required.", "CONSENT_REQUIRED", 403);
  if (hasFace(ctx.mode) && !status.faceEnrolled) fail("Please enrol a new selfie; enrollment lasts 90 days.", "FACE_ENROLLMENT_REQUIRED", 403);
  if (hasSignature(ctx.mode) && !status.signatureEnrolled) fail("Please enrol a new signature; enrollment lasts 90 days.", "SIGNATURE_ENROLLMENT_REQUIRED", 403);
  const image = hasFace(ctx.mode) ? jpegBytes(body.selfie) : null;
  const template = hasSignature(ctx.mode) ? normalizeSignature(body.signature) : null;
  const hash = template ? await signatureHash(body.signature) : null;
  let score: number | null = null;
  if (template && hash && enrollment.signature_template) {
    assertFreshSignature(hash, enrollment.signature_hash, enrollment.last_signature_hash);
    score = signatureScore(enrollment.signature_template, template);
    if (!Number.isFinite(score) || score < SIGNATURE_THRESHOLD) fail("Signature does not match your enrolled signature. Draw it again.", "SIGNATURE_MISMATCH", 403);
  }
  const id = crypto.randomUUID(), uploaded: string[] = [];
  let evidenceSaved = false, attendanceSaved = false;
  try {
    const selfiePath = image ? await upload(ctx, "evidence", id, "selfie", image) : null;
    if (selfiePath) uploaded.push(selfiePath);
    const signaturePath = template ? await upload(ctx, "evidence", id, "signature", signatureSvg(template)) : null;
    if (signaturePath) uploaded.push(signaturePath);
    const { error: evidenceError } = await ctx.admin.rpc("staff_attendance_reserve_evidence", {
      p_id: id, p_school_id: ctx.schoolId, p_user_id: ctx.userId, p_mode: ctx.mode,
      p_selfie_path: selfiePath, p_signature_path: signaturePath, p_signature_score: score,
      p_signature_hash: hash, p_enrolled_signature_hash: enrollment.signature_hash,
      p_face_enrolled_at: enrollment.face_enrolled_at,
    });
    checkDb(evidenceError, "Evidence verification"); evidenceSaved = true;
    // CRITICAL: USER JWT, not service role. Preserve current GPS/date/window/RLS
    // rules and audited identity. SQL insert guard independently verifies evidence.
    const { data: record, error } = await ctx.userClient.from("staff_attendance").insert({
      id, school_id: ctx.schoolId, user_id: ctx.userId, method: "GPS",
      clock_in_lat: lat, clock_in_lng: lng, clock_in_accuracy: accuracy,
    }).select(RECORD_SELECT).single();
    checkDb(error, "Attendance recording"); attendanceSaved = true;
    await clearJournal(ctx.admin, uploaded);
    return { record }; // Never append signature scores/vectors to ordinary rows.
  } catch (error) {
    if (!attendanceSaved) {
      // If the insert response was lost, never delete potentially committed proof.
      const { data: persisted, error: lookupError } = await ctx.admin.from("staff_attendance").select("id").eq("id", id).maybeSingle();
      if (!lookupError && !persisted) {
        if (evidenceSaved) await ctx.admin.from("staff_attendance_evidence").delete().eq("id", id);
        try { await removeFiles(ctx.admin, uploaded); await clearJournal(ctx.admin, uploaded); } catch { /* queue retries */ }
      }
    }
    throw error;
  }
}

function recordId(body: Record<string, unknown>): string {
  const id = text(body.recordId) || text(body.record_id) || text(body.id);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) fail("A valid attendance record ID is required.", "INVALID_RECORD_ID");
  return id;
}
function requireSchoolAdmin(ctx: Context): void {
  if (ctx.role !== "school_admin") fail("Only your school's active school administrator may review or delete evidence.", "NOT_SCHOOL_ADMIN", 403);
}
async function review(ctx: Context, body: Record<string, unknown>) {
  requireSchoolAdmin(ctx);
  const id = recordId(body);
  const { data: attendance, error: recordError } = await ctx.admin.from("staff_attendance").select("id,method,created_at")
    .eq("id", id).eq("school_id", ctx.schoolId).maybeSingle();
  checkDb(recordError, "Record lookup");
  if (!attendance) fail("Attendance record not found in your school.", "NOT_FOUND", 404);
  const { data: evidence, error } = await ctx.admin.from("staff_attendance_evidence")
    .select("id,mode,selfie_path,signature_path,signature_score,created_at").eq("id", id).eq("school_id", ctx.schoolId).maybeSingle();
  checkDb(error, "Evidence lookup");
  if (!evidence || attendance.method === "Manual" || Date.parse(evidence.created_at) <= Date.now() - 90 * 86400000) {
    return { id, mode: evidence?.mode || ctx.mode, signatureScore: null, selfieUrl: null, signatureUrl: null,
      createdAt: evidence?.created_at || attendance.created_at, expiresIn: 0 };
  }
  // Keep media behind THIS authenticated, school-scoped no-store response.
  // Storage signed links can continue serving cached bytes after origin deletion.
  // Inline data URLs provide no separately reusable network download capability.
  const privateImage = async (path: string | null, mime: string): Promise<string | null> => {
    if (!path) return null;
    const { data, error: downloadError } = await ctx.admin.storage.from(BUCKET).download(path);
    checkDb(downloadError, "Private evidence loading");
    if (!data) fail("Private evidence is unavailable.", "EVIDENCE_UNAVAILABLE", 404);
    const bytes = new Uint8Array(await data.arrayBuffer());
    if (bytes.length > MAX_JPEG_BYTES) fail("Invalid private evidence size.", "EVIDENCE_UNAVAILABLE", 500);
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 32768) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
    }
    return `data:${mime};base64,${btoa(binary)}`;
  };
  const [selfieUrl, signatureUrl] = await Promise.all([
    privateImage(evidence.selfie_path, "image/jpeg"), privateImage(evidence.signature_path, "image/svg+xml"),
  ]);
  return { id, mode: evidence.mode, signatureScore: evidence.signature_score, selfieUrl, signatureUrl,
    createdAt: evidence.created_at, expiresIn: 0 };
}
async function deleteRecord(ctx: Context, body: Record<string, unknown>) {
  requireSchoolAdmin(ctx);
  const id = recordId(body);
  const { data: record, error: recordError } = await ctx.admin.from("staff_attendance").select("id")
    .eq("id", id).eq("school_id", ctx.schoolId).maybeSingle();
  checkDb(recordError, "Record lookup");
  if (!record) fail("Attendance record not found in your school.", "NOT_FOUND", 404);
  const { data: evidence, error: evidenceError } = await ctx.admin.from("staff_attendance_evidence")
    .select("selfie_path,signature_path").eq("id", id).eq("school_id", ctx.schoolId).maybeSingle();
  checkDb(evidenceError, "Evidence lookup");
  const paths = [evidence?.selfie_path || null, evidence?.signature_path || null];
  // Remove real storage files FIRST. If this fails, leave DB rows and references
  // intact. DB trigger atomically deletes evidence/queues paths with attendance.
  await removeFiles(ctx.admin, paths);
  const { error } = await ctx.admin.from("staff_attendance").delete().eq("id", id).eq("school_id", ctx.schoolId);
  checkDb(error, "Record deletion");
  await clearJournal(ctx.admin, paths);
  return { deleted: true, id };
}

async function constantTimeEqual(left: string, right: string): Promise<boolean> {
  const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  const [a, b] = await Promise.all([digest(left), digest(right)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}
async function cleanup(admin: SupabaseClient, bearer: string) {
  const { data: config, error } = await admin.from("staff_attendance_retention_config").select("cleanup_token").eq("id", true).single();
  checkDb(error, "Retention configuration");
  // Special cron secret, not a user JWT or the project's service-role JWT.
  if (!config?.cleanup_token || !bearer || !(await constantTimeEqual(bearer, config.cleanup_token))) fail("Invalid cleanup authorization.", "UNAUTHORIZED", 401);
  const { data: staged, error: stageError } = await admin.rpc("staff_attendance_stage_expired", { p_limit: BATCH_SIZE });
  checkDb(stageError, "Retention staging");
  const { data: queue, error: queueError } = await admin.rpc("staff_attendance_claim_deletions", { p_limit: BATCH_SIZE });
  checkDb(queueError, "Deletion queue claiming");
  let filesRemoved = 0, filesFailed = 0;
  // Bounded work: 100 queue entries, batches of 20 API removals. No recursive list.
  const paths: string[] = (queue || []).map((row: { path: string }) => row.path);
  for (let start = 0; start < paths.length; start += 20) {
    const batch = paths.slice(start, start + 20);
    try {
      await removeFiles(admin, batch);
      await clearJournal(admin, batch);
      filesRemoved += batch.length;
    } catch { filesFailed += batch.length; } // leased entries retry; no secret/path output
  }
  const { count, error: countError } = await admin.from("staff_attendance_deletion_queue").select("path", { head: true, count: "exact" });
  checkDb(countError, "Deletion queue count");
  return { ...(staged || {}), filesRemoved, filesFailed, queueRemaining: count || 0, batchSize: BATCH_SIZE };
}

Deno.serve(async (req: Request) => {
  let headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin" });
  const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  try {
    headers = cors(req);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (req.method !== "POST") fail("Method not allowed.", "METHOD_NOT_ALLOWED", 405);
    const authHeader = req.headers.get("Authorization") || "";
    const bearer = authHeader.match(/^Bearer ([^\s]+)$/i)?.[1] || "";
    if (!bearer || bearer.length > 8192) fail("Authorization is required.", "UNAUTHORIZED", 401);
    const body = await readBody(req), action = text(body.action);
    const url = Deno.env.get("SUPABASE_URL"), anonKey = Deno.env.get("SUPABASE_ANON_KEY"), serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) fail("Attendance security is not configured.", "NOT_CONFIGURED", 503);
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    if (action === "cleanup") return respond(await cleanup(admin, bearer));
    if (!["status", "enroll", "check-in", "review", "delete-record"].includes(action)) fail("Unknown action.", "INVALID_ACTION");
    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${bearer}` } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    // Always verify the JWT with Auth; never decode-and-trust claims/client user IDs.
    const { data: authData, error: authError } = await userClient.auth.getUser(bearer);
    if (authError || !authData.user) fail("Please sign in again.", "UNAUTHORIZED", 401);
    // Claims are consulted ONLY after Auth has verified this exact signed token.
    // The existing support impersonation flow issues magic-link/OTP sessions.
    // Requiring password authentication prevents those sessions from enrolling,
    // reviewing, or deleting private biometric data even when targeting an admin.
    let passwordAuthenticated = false;
    try {
      const encoded = bearer.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const claims = JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")));
      passwordAuthenticated = claims.sub === authData.user.id && Array.isArray(claims.amr)
        && claims.amr.some((entry: { method?: string }) => entry.method === "password");
    } catch { /* Fail closed on missing or unsupported session markers. */ }
    if (!passwordAuthenticated) fail("For attendance privacy, sign in directly with your staff email and password. Support or magic-link sessions cannot access biometric attendance.", "DIRECT_SIGN_IN_REQUIRED", 403);
    const { data: profile, error: profileError } = await admin.from("profiles").select("id,school_id,role,is_active").eq("id", authData.user.id).maybeSingle();
    checkDb(profileError, "Profile lookup");
    if (!profile || profile.is_active !== true || !profile.school_id || !TRACKED_ROLES.includes(profile.role)) fail("An active school staff profile is required.", "NOT_STAFF", 403);
    // Fetch CURRENT settings on EVERY action, not client/localStorage settings.
    const { data: school, error: schoolError } = await admin.from("schools").select("id,status,attendance_security_mode,staff_attendance_enabled").eq("id", profile.school_id).maybeSingle();
    checkDb(schoolError, "School lookup");
    if (!school || school.status !== "active" || !["face","signature","both"].includes(school.attendance_security_mode)) fail("An active school is required.", "INACTIVE_SCHOOL", 403);
    const ctx: Context = { admin, userClient, userId: authData.user.id, schoolId: school.id, role: profile.role, mode: school.attendance_security_mode as Mode, enabled: school.staff_attendance_enabled === true };
    switch (action) {
      case "status": return respond(statusFor(ctx.mode, await getEnrollment(ctx)));
      case "enroll": return respond(await enroll(ctx, body));
      case "check-in": return respond(await checkIn(ctx, body));
      case "review": return respond(await review(ctx, body));
      case "delete-record": return respond(await deleteRecord(ctx, body));
    }
    fail("Unknown action.", "INVALID_ACTION");
  } catch (error) {
    if (error instanceof HttpError) return respond({ error: error.message, code: error.code }, error.status);
    if (error instanceof SignatureError) return respond({ error: error.message, code: error.code }, 400);
    // No raw exception logging or response: templates/tokens/credentials stay private.
    return respond({ error: "Attendance security could not complete the request. Please try again.", code: "SERVER_ERROR" }, 500);
  }
});
