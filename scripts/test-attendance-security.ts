/**
 * Local-only regression checks. No Supabase/project access or production writes.
 * Run: node --experimental-transform-types scripts/test-attendance-security.ts
 * Or:  deno run --allow-read scripts/test-attendance-security.ts
 * Static SQL checks are not a substitute for parent-owned database/RLS validation.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assertFreshSignature, normalizeSignature, signatureHash, signatureScore,
  signatureSvg, validateStrokes, SIGNATURE_THRESHOLD, type Strokes,
} from "../supabase/functions/attendance-security/signature.ts";

const master: Strokes = [
  Array.from({ length: 121 }, (_, i) => {
    const u = i / 120;
    return { x: 30 + 240 * u, y: 90 + 35 * Math.sin(6 * Math.PI * u) + 13 * Math.sin(13 * Math.PI * u), t: i * 8 };
  }),
  Array.from({ length: 65 }, (_, i) => {
    const u = i / 64;
    return { x: 50 + 180 * u, y: 150 - 30 * u + 10 * Math.sin(2 * Math.PI * u), t: 1300 + i * 10 };
  }),
];
const redraw: Strokes = master.map((s, si) => s.map((p, i) => ({
  x: 80 + p.x * 1.19 + Math.sin(i * 0.38 + si) * 1.2,
  y: 20 + p.y * 1.18 + Math.cos(i * 0.45 + si) * 1.6,
  t: (p.t || 0) + 5000,
})));
const template = normalizeSignature(master), candidate = normalizeSignature(redraw);
const positive = signatureScore(template, candidate);
assert.ok(positive >= SIGNATURE_THRESHOLD, `A fresh translated/scaled redraw should match: ${positive}`);
const transformed = master.map(s => s.map(p => ({ x: p.x * 2.5 - 70, y: p.y * 2.5 + 120 })));
assert.ok(signatureScore(template, normalizeSignature(transformed)) > 0.999, "Translation/uniform scale normalization must be invariant");
// Sampling frequency is not the identity: insert extra collinear points.
const dense = master.map(s => s.flatMap((p, i) => i === s.length - 1 ? [p] : [p, { x: (p.x + s[i + 1].x) / 2, y: (p.y + s[i + 1].y) / 2 }]));
assert.ok(signatureScore(template, normalizeSignature(dense)) > 0.999, "Arc-length resampling must ignore sampling frequency");

const negative: Strokes = [
  Array.from({ length: 121 }, (_, i) => ({ x: 150 + 90 * Math.cos(i / 120 * 2 * Math.PI), y: 130 + 70 * Math.sin(i / 120 * 2 * Math.PI) })),
  Array.from({ length: 65 }, (_, i) => ({ x: 80 + i * 2, y: 210 + 10 * Math.sin(i * 0.2) })),
];
const negativeScore = signatureScore(template, normalizeSignature(negative));
assert.ok(negativeScore < SIGNATURE_THRESHOLD, `A different shape must not match: ${negativeScore}`);
assert.equal(signatureScore(template, normalizeSignature([master[0]])), 0, "Stroke count must match");
assert.ok(signatureScore(template, normalizeSignature([...master].reverse())) < SIGNATURE_THRESHOLD, "Stroke order must match");
assert.ok(signatureScore(template, normalizeSignature(master.map(s => [...s].reverse()))) < SIGNATURE_THRESHOLD, "Pen direction must match");
assert.throws(() => validateStrokes([]), /complete signature/);
assert.throws(() => validateStrokes([[]]), /Empty/);
assert.throws(() => validateStrokes([[{ x: 1, y: 1 }]]), /single-point/);
assert.throws(() => validateStrokes([Array.from({ length: 20 }, () => ({ x: 1, y: 1 }))]), /dot/);
assert.throws(() => validateStrokes([Array.from({ length: 20 }, (_, i) => ({ x: i * 10, y: 20 }))]), /straight line/);
assert.throws(() => validateStrokes([Array.from({ length: 20 }, (_, i) => ({ x: i * 10, y: i * 10 }))]), /straight line/);
assert.throws(() => validateStrokes([[...master[0], { x: NaN, y: 3 }]]), /finite/);
assert.throws(() => validateStrokes([[...master[0], { x: 3, y: Infinity }]]), /finite/);
assert.throws(() => validateStrokes([[...master[0], { x: 3, y: 4, t: NaN }]]), /finite/);
assert.throws(() => validateStrokes([Array.from({ length: 5001 }, (_, i) => ({ x: i, y: Math.sin(i) * 50 }))]), /too many/);

const enrolledHash = await signatureHash(master), freshHash = await signatureHash(redraw);
assert.notEqual(enrolledHash, freshHash, "Fresh raw redraw must have a different replay hash");
assert.equal(enrolledHash, await signatureHash(master.map(s => s.map(p => ({ ...p, t: (p.t || 0) + 999999 })))), "Timestamp tampering must not bypass replay detection");
assert.throws(() => assertFreshSignature(enrolledHash, enrolledHash, null), /replayed/);
assert.throws(() => assertFreshSignature(freshHash, enrolledHash, freshHash), /replayed/);
assert.doesNotThrow(() => assertFreshSignature(freshHash, enrolledHash, null));
const svg = signatureSvg(candidate);
assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
assert.doesNotMatch(svg, /script|foreignObject|onload|href|NaN|Infinity/i);
assert.equal((svg.match(/<path /g) || []).length, master.length);

const sql = readFileSync(new URL("../supabase/migrations/20261128_staff_attendance_security.sql", import.meta.url), "utf8");
const edge = readFileSync(new URL("../supabase/functions/attendance-security/index.ts", import.meta.url), "utf8");
assert.match(sql, /attendance_security_mode text NOT NULL DEFAULT 'face'/);
assert.match(sql, /p\.role = 'school_admin' AND p\.is_active IS TRUE AND s\.status = 'active'/);
assert.match(sql, /CREATE TRIGGER staff_attendance_security_guard BEFORE INSERT ON public\.staff_attendance/);
assert.doesNotMatch(sql, /CREATE OR REPLACE FUNCTION public\.staff_attendance_before_write/);
assert.match(sql, /IF NEW\.method = 'Manual' THEN RETURN NEW/);
assert.match(sql, /v_e\.created_at < now\(\)-interval '2 minutes'/);
assert.match(sql, /v_e\.mode <> v_mode/);
assert.match(sql, /v_e\.signature_score BETWEEN 0\.78 AND 1/);
assert.match(sql, /REVOKE ALL ON TABLE public\.%I FROM PUBLIC, anon, authenticated/);
assert.match(sql, /AS RESTRICTIVE[\s\S]*bucket_id <> 'staff-attendance-biometric'/);
assert.match(sql, /REVOKE DELETE ON public\.staff_attendance FROM authenticated, anon/);
assert.match(sql, /AFTER DELETE ON public\.staff_attendance/);
assert.match(sql, /BEFORE DELETE ON public\.staff_attendance_evidence/);
assert.match(sql, /last_signature_hash=p_signature_hash/);
assert.match(sql, /FOR UPDATE SKIP LOCKED/);
assert.doesNotMatch(sql, /DELETE\s+FROM\s+storage\.objects/i);
assert.doesNotMatch(sql, /CREATE POLICY[^;]*ON public\.staff_attendance_(enrollments|evidence)[^;]*TO authenticated/s);
assert.match(edge, /userClient\.auth\.getUser\(bearer\)/);
assert.match(edge, /claims\.sub === authData\.user\.id/);
assert.match(edge, /entry\.method === "password"/);
assert.match(edge, /if \(!passwordAuthenticated\) fail\([^\n]+"DIRECT_SIGN_IN_REQUIRED", 403\)/);
assert.match(edge, /ctx\.userClient\.from\("staff_attendance"\)\.insert/);
assert.doesNotMatch(edge, /ctx\.admin\.from\("staff_attendance"\)\.insert/);
assert.match(edge, /body\.mode !== ctx\.mode/);
assert.match(edge, /body\.consent !== true/);
assert.match(edge, /ctx\.role !== "school_admin"/);
assert.doesNotMatch(edge, /\.createSignedUrl\(/);
assert.match(edge, /\.storage\.from\(BUCKET\)\.download\(path\)/);
assert.match(edge, /"Cache-Control": "no-store"/);
assert.match(edge, /constantTimeEqual\(bearer, config\.cleanup_token\)/);
assert.match(edge, /\.storage\.from\(BUCKET\)\.remove\(values\)/);
assert.match(edge, /if \(action === "cleanup"\) return respond\(await cleanup\(admin, bearer\)\)/);
assert.doesNotMatch(edge, /Access-Control-Allow-Origin[^\n]*["']\*["']/);
assert.ok(sql.includes("staff-attendance-v1-2026-11-28") && edge.includes("staff-attendance-v1-2026-11-28"));
assert.equal(edge.match(/export const CONSENT_TEXT = "([^"]+)"/)?.[1], sql.match(/v_text constant text := '([^']+)'/)?.[1], "Stored consent copy must match the edge/UI version");
assert.match(edge, /signatureScore: null, selfieUrl: null, signatureUrl: null/);
assert.match(edge, /createdAt: evidence\.created_at/);
assert.match(sql, /CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog/);
assert.match(sql, /CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions/);
assert.match(sql, /CREATE OR REPLACE FUNCTION public\.staff_attendance_schedule_cleanup/);
assert.doesNotMatch(sql, /^SELECT cron\.schedule/m, "Parent owns activation of the cron job");

console.log(`Attendance-security local checks passed. Positive redraw=${positive.toFixed(3)}, negative shape=${negativeScore.toFixed(3)}, threshold=${SIGNATURE_THRESHOLD}.`);
console.log("Signature input, replay, stroke/direction, safe SVG, and static security guards passed; live database/RLS/storage checks remain parent-owned.");
