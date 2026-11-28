import { supabase } from '@/lib/supabase/client';
import type { StaffAttendanceRecord } from '@/lib/staffAttendance';

export type AttendanceSecurityMode = 'face' | 'signature' | 'both';
/** A point in the signature canvas's fixed backing-coordinate space. */
export interface Stroke {
  x: number;
  y: number;
  t?: number;
}
export type AttendanceSignature = Stroke[][];

export interface AttendanceSecurityStatus {
  mode: AttendanceSecurityMode;
  consented: boolean;
  faceEnrolled: boolean;
  signatureEnrolled: boolean;
  faceExpiresAt: string | null;
  signatureExpiresAt: string | null;
}

export const ATTENDANCE_CONSENT_TEXT = 'I consent to Zamifu Analytics storing my facial image and signature data for the sole purpose of staff attendance verification. This data will only be reviewed by authorized School Admins.';

export class AttendanceSecurityError extends Error {
  readonly code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = 'AttendanceSecurityError';
    this.code = code;
  }
}

export function requiresFace(mode: AttendanceSecurityMode): boolean {
  return mode === 'face' || mode === 'both';
}

export function requiresSignature(mode: AttendanceSecurityMode): boolean {
  return mode === 'signature' || mode === 'both';
}

export function securityModeLabel(mode: AttendanceSecurityMode): string {
  return mode === 'both' ? 'Live selfie and drawn signature' : mode === 'face' ? 'Live selfie' : 'Drawn signature';
}

export function enrollmentIsCurrent(enrolled: boolean, expiresAt: string | null): boolean {
  return enrolled && Boolean(expiresAt) && Number.isFinite(Date.parse(expiresAt!)) && Date.parse(expiresAt!) > Date.now();
}

export function hasRequiredEnrollment(status: AttendanceSecurityStatus): boolean {
  return status.consented
    && (!requiresFace(status.mode) || enrollmentIsCurrent(status.faceEnrolled, status.faceExpiresAt))
    && (!requiresSignature(status.mode) || enrollmentIsCurrent(status.signatureEnrolled, status.signatureExpiresAt));
}

/** Mirror server geometry/size checks, additionally enforcing this pad's canvas bounds. */
export function isSignatureValid(strokes: AttendanceSignature): boolean {
  if (!Array.isArray(strokes) || !strokes.length || strokes.length > 32) return false;
  let total = 0;
  for (const stroke of strokes) {
    if (!Array.isArray(stroke) || stroke.length < 2) return false;
    total += stroke.length;
    if (total > 5000) return false;
    if (stroke.some((point) => !point || typeof point !== 'object'
      || !Number.isFinite(point.x) || !Number.isFinite(point.y)
      || point.x < 0 || point.x > 600 || point.y < 0 || point.y > 240
      || (point.t !== undefined && (!Number.isFinite(point.t) || point.t < 0)))) return false;
  }
  if (total < 12) return false;
  const points = strokes.flat();
  let pathLength = 0;
  for (const stroke of strokes) {
    let strokeLength = 0;
    for (let index = 1; index < stroke.length; index += 1) {
      strokeLength += Math.hypot(stroke[index].x - stroke[index - 1].x, stroke[index].y - stroke[index - 1].y);
    }
    if (strokeLength < 1) return false;
    pathLength += strokeLength;
  }
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  const span = Math.max(width, height);
  const meanX = xs.reduce((sum, x) => sum + x, 0) / total;
  const meanY = ys.reduce((sum, y) => sum + y, 0) / total;
  let xx = 0, yy = 0, xy = 0;
  for (const point of points) {
    xx += (point.x - meanX) ** 2;
    yy += (point.y - meanY) ** 2;
    xy += (point.x - meanX) * (point.y - meanY);
  }
  const trace = xx + yy;
  const discriminant = Math.sqrt(Math.max(0, (xx - yy) ** 2 + 4 * xy ** 2));
  const minorRatio = trace > 0 ? (trace - discriminant) / (2 * trace) : 0;
  return span >= 20 && Math.min(width, height) / span >= 0.08
    && pathLength >= 40 && pathLength / span >= 1.25 && minorRatio >= 0.004;
}

export async function callAttendanceSecurity<T = unknown>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('attendance-security', { body });
  if (error) {
    // FunctionsHttpError keeps the actual server error/code in its Response context.
    let details: { error?: string; code?: string } | null = null;
    try {
      const context = (error as { context?: Response }).context;
      if (context && typeof context.json === 'function') {
        details = await (typeof context.clone === 'function' ? context.clone() : context).json();
      }
    } catch { /* An unavailable function may return HTML rather than JSON. */ }
    throw new AttendanceSecurityError(details?.error || error.message || 'Attendance security is unavailable. Please try again later.', details?.code);
  }
  if (!data || typeof data !== 'object') {
    throw new AttendanceSecurityError('Attendance security returned an invalid response. Please try again later.');
  }
  const result = data as { error?: string; code?: string };
  if (result.error) throw new AttendanceSecurityError(result.error, result.code);
  return data as T;
}

function parseStatus(data: unknown): AttendanceSecurityStatus {
  const value = data as AttendanceSecurityStatus;
  if (!value || !['face', 'signature', 'both'].includes(value.mode)
    || typeof value.consented !== 'boolean' || typeof value.faceEnrolled !== 'boolean'
    || typeof value.signatureEnrolled !== 'boolean'
    || !(value.faceExpiresAt === null || typeof value.faceExpiresAt === 'string')
    || !(value.signatureExpiresAt === null || typeof value.signatureExpiresAt === 'string')) {
    throw new AttendanceSecurityError('Attendance security status could not be verified. Clock-in cannot continue.');
  }
  return value;
}

export async function getAttendanceSecurityStatus(): Promise<AttendanceSecurityStatus> {
  return parseStatus(await callAttendanceSecurity({ action: 'status' }));
}

export async function enrollAttendanceSecurity(payload: {
  consent: true;
  selfie?: string;
  signature?: AttendanceSignature;
}): Promise<AttendanceSecurityStatus> {
  return parseStatus(await callAttendanceSecurity({ action: 'enroll', ...payload }));
}

export async function secureAttendanceCheckIn(payload: {
  mode: AttendanceSecurityMode;
  lat: number;
  lng: number;
  accuracy: number;
  selfie?: string;
  signature?: AttendanceSignature;
}): Promise<StaffAttendanceRecord> {
  const result = await callAttendanceSecurity<{ record?: StaffAttendanceRecord }>({ action: 'check-in', ...payload });
  if (!result.record?.id || !result.record.clock_in_time) {
    throw new AttendanceSecurityError('Clock-in was not confirmed. Refresh your attendance status before trying again.');
  }
  return result.record;
}

export function attendanceProfilePath(role: string | undefined): string {
  return role === 'teacher' ? '/teacher/profile' : role === 'school_admin' ? '/school-admin/profile' : '/staff/profile';
}
