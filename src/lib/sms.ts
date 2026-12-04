// ─── SMS API Integration ─────────────────────────────────────────────────────
// Supports Olympus SMS (default, no config needed) and Africa's Talking (per-school)

import { calculateGradeForClass, getSchoolLevelBand } from '@/lib/grading';
import { supabaseUntyped } from '@/lib/supabase/client';

const OLYMPUS_API_URL = 'https://sms.ots.co.ke/api/v3/sms/send';
// Public registration is migrated to the server function below; this is retained
// only as a defensive empty fallback for callers that still provide a provider config.
const OLYMPUS_API_TOKEN = '';
const OLYMPUS_SENDER_ID = 'ZAMIFU';

interface SMSPayload {
  recipient: string;
  sender_id: string;
  type: 'plain';
  message: string;
}

interface SMSResponse {
  success: boolean;
  message?: string;
  data?: any;
  error?: string;
}

export interface SmsDeliverySummary {
  attempted: number;
  sent: number;
  failed: number;
  balanceRemaining: number | null;
  errors: string[];
  timestamp: string;
}

/** Normalize single-send and sendBulkSMS responses into one auditable UI summary. */
export function summarizeSmsAttempts(attempts: Array<SMSResponse | any>, attemptedOverride?: number): SmsDeliverySummary {
  const rows = attempts.flatMap((attempt: any) => Array.isArray(attempt?.data) ? attempt.data : [attempt]).filter(Boolean);
  const sent = rows.filter((row: any) => row.success === true).length;
  const failedRows = rows.filter((row: any) => row.success !== true);
  const attempted = Math.max(Number(attemptedOverride || 0), rows.length);
  const balances = rows
    .map((row: any) => Number(row?.smsBalance ?? row?.data?.smsBalance))
    .filter((value: number) => Number.isFinite(value));
  const errors = Array.from(new Set(failedRows.map((row: any) => row.error || row.message).filter(Boolean).map(String))).slice(0, 3);
  return {
    attempted,
    sent,
    failed: Math.max(failedRows.length, attempted - sent),
    balanceRemaining: balances.length ? balances[balances.length - 1] : null,
    errors,
    timestamp: new Date().toISOString(),
  };
}

export function formatSmsDeliverySummary(summary: SmsDeliverySummary): string {
  const balance = summary.balanceRemaining === null ? 'not returned' : `${summary.balanceRemaining} credit${summary.balanceRemaining === 1 ? '' : 's'}`;
  const failure = summary.errors.length ? ` First failure: ${summary.errors[0]}` : '';
  return `SMS delivery — attempted ${summary.attempted}, sent ${summary.sent}, failed ${summary.failed}; balance remaining ${balance}.${failure}`;
}

export interface SMSConfig {
  provider: 'olympus' | 'africastalking';
  apiKey?: string;
  username?: string;
  senderId?: string;
}

export interface ResultsSmsClassData {
  curriculum?: string | null;
  grade_level?: number | string | null;
  level?: number | string | null;
  name?: string | null;
}

function getLearnerLevelLabel(classData?: ResultsSmsClassData, fallbackClassName = ''): string {
  const className = String(classData?.name || fallbackClassName || '').trim();
  const normalizedName = className.toLowerCase();

  if (/\bpp\s*1\b|pre[-\s]?primary\s*1/.test(normalizedName)) return 'PP1';
  if (/\bpp\s*2\b|pre[-\s]?primary\s*2/.test(normalizedName)) return 'PP2';

  const rawLevel = classData?.grade_level ?? classData?.level;
  const parsedLevel = typeof rawLevel === 'number'
    ? rawLevel
    : parseInt(String(rawLevel ?? '').replace(/[^0-9]/g, ''), 10);
  if (Number.isFinite(parsedLevel) && parsedLevel >= 1 && parsedLevel <= 12) {
    return `Grade ${parsedLevel}`;
  }

  const gradeMatch = className.match(/grade\s*(\d{1,2})/i);
  if (gradeMatch) return `Grade ${gradeMatch[1]}`;
  return className || 'Class';
}

export function normalizePhone(phone: string): string {
  let normalizedPhone = phone.trim().replace(/\s/g, '');
  if (normalizedPhone.startsWith('0')) {
    normalizedPhone = '254' + normalizedPhone.slice(1);
  }
  if (normalizedPhone.startsWith('+')) {
    normalizedPhone = normalizedPhone.slice(1);
  }
  return normalizedPhone;
}

function cleanMessage(message: string): string {
  return message.replace(/[^\w\s.,;:!?@#$%&*()\-+=/[\]{}|<>~^`\n]/g, '');
}

/**
 * Send SMS via Olympus API (default, no config needed)
 */
async function sendViaOlympus(phone: string, message: string): Promise<SMSResponse> {
  const payload: SMSPayload = {
    recipient: normalizePhone(phone),
    sender_id: OLYMPUS_SENDER_ID,
    type: 'plain',
    message: cleanMessage(message),
  };

  const response = await fetch(OLYMPUS_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${OLYMPUS_API_TOKEN}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json();

  const providerStatus = String(data?.status || '').toLowerCase();
  const providerMessage = String(data?.message || data?.remarks || '').trim();
  const providerFailure = providerStatus === 'error'
    || data?.success === false
    || /unauthenticated|unauthorized|invalid token|authentication failed|insufficient balance|failed/i.test(providerMessage);
  if (response.ok && !providerFailure) {
    return { success: true, message: 'SMS sent successfully', data };
  }
  return { success: false, error: providerMessage || `HTTP ${response.status}` };
}

/**
 * Send SMS via Africa's Talking API (requires API key and username)
 */
async function sendViaAfricasTalking(
  phone: string,
  message: string,
  apiKey: string,
  username: string,
  senderId: string
): Promise<SMSResponse> {
  const url = 'https://api.africastalking.com/version1/messaging';
  const formData = new URLSearchParams({
    username,
    to: `+${normalizePhone(phone)}`,
    message: cleanMessage(message),
    from: senderId || '',
  });

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'apiKey': apiKey,
      },
      body: formData.toString(),
    });

    const data = await response.json();
    const recipient = data?.SMSMessageData?.Recipients?.[0];

    if (recipient?.status === 'Success' || recipient?.statusCode === 101) {
      return { success: true, message: 'SMS sent successfully', data };
    } else {
      return { success: false, error: recipient?.status || 'SMS send failed', data };
    }
  } catch (error: any) {
    return { success: false, error: error.message || 'Failed to send SMS' };
  }
}

async function readFunctionError(error: any, fallback: string): Promise<string> {
  let message = error?.message || fallback;
  try {
    const responseBody = await error?.context?.json?.();
    if (responseBody?.error) message = responseBody.error;
  } catch {
    // Keep the safe fallback when the response body is unavailable.
  }
  return message;
}

async function invokeServerSms(body: Record<string, unknown>): Promise<SMSResponse> {
  const { data, error } = await supabaseUntyped.functions.invoke('send-sms', { body });
  if (error) return { success: false, error: await readFunctionError(error, 'SMS service request failed') };
  return data?.success
    ? { success: true, message: data.message || 'SMS sent successfully', data }
    : { success: false, error: data?.error || 'SMS delivery failed' };
}

/**
 * Send a single SMS. School-originated messages are processed by the server so
 * credits are reserved before delivery and refunded automatically on failure.
 */
export async function sendSMS(
  phone: string,
  message: string,
  config?: SMSConfig,
  schoolId?: string,
): Promise<SMSResponse> {
  try {
    if (!phone || phone.trim().length < 10) return { success: false, error: 'Invalid phone number' };
    if (!message || !message.trim()) return { success: false, error: 'Message is empty' };

    // A schoolId marks a paid school-originated message. Provider credentials
    // remain server-side and are never accepted from the browser for billing.
    if (schoolId) return invokeServerSms({ phone, message, school_id: schoolId });

    // Registration OTPs happen before a school session exists and are handled
    // as a controlled transactional onboarding action by the Edge Function.
    if (!config) return invokeServerSms({ action: 'registration_otp', phone, message });

    // Keep explicit provider-config support for non-school legacy callers, but
    // never embed the default provider credential in the browser bundle.
    if (config.provider === 'africastalking' && config.apiKey && config.username) {
      return await sendViaAfricasTalking(phone, message, config.apiKey, config.username, config.senderId || 'ZAMIFU');
    }
    return await sendViaOlympus(phone, message);
  } catch (error: any) {
    return { success: false, error: error.message || 'Failed to send SMS' };
  }
}

/**
 * Send a school SMS through the same server-side wallet path used by all
 * school-admin screens.
 */
export async function sendSMSWithSchoolConfig(
  phone: string,
  message: string,
  schoolId: string,
): Promise<SMSResponse> {
  return sendSMS(phone, message, undefined, schoolId);
}

/**
 * Send bulk SMS to multiple recipients
 * @param recipients - Array of phone numbers
 * @param message - Message text
 * @param config - SMS provider config
 */
export async function sendBulkSMS(
  recipients: string[],
  message: string,
  config?: SMSConfig,
  schoolId?: string,
): Promise<SMSResponse> {
  if (!recipients || !Array.isArray(recipients) || recipients.length === 0) {
    return { success: false, error: 'No recipients provided' };
  }
  if (!message || message.trim().length === 0) {
    return { success: false, error: 'Message is empty' };
  }

  const uniqueRecipients = [...new Map(recipients
    .filter((phone): phone is string => typeof phone === 'string' && phone.trim().length >= 10)
    .map((phone) => [normalizePhone(phone), phone] as const)).values()];
  const results: any[] = [];
  let successCount = 0;
  let failCount = 0;

  for (const phone of uniqueRecipients) {
    if (!phone || typeof phone !== 'string' || phone.trim().length < 10) {
      failCount++;
      results.push({ phone: phone || 'invalid', success: false, error: 'Invalid phone number' });
      continue;
    }
    const result = await sendSMS(phone, message, config, schoolId);
    if (result.success) {
      successCount++;
    } else {
      failCount++;
    }
    results.push({ phone, ...result });
  }

  return {
    success: failCount === 0,
    message: `Sent: ${successCount}, Failed: ${failCount}`,
    data: results,
  };
}

// ─── Welcome SMS Messages ────────────────────────────────────────────────────

// Normalize any anti-spam obfuscation (e.g. "(at)", " at ") back to a real "@"
// so welcome messages always show a login-ready email and password.
export function normalizeCredential(value: string): string {
  return String(value || '')
    .replace(/\(at\)/gi, '@')
    .replace(/\bat\b/gi, '@')
    .replace(/\(dot\)/gi, '.')
    .replace(/\s*@\s*/g, '@');
}

export function generateWelcomeSMS(
  firstName: string,
  role: string,
  email: string,
  password: string,
  schoolName?: string
): string {
  const schoolLine = schoolName ? ` at ${schoolName}` : '';
  const login = normalizeCredential(email);
  const pass = normalizeCredential(password);
  return `Welcome to Zamifu Analytics${schoolLine}!\n\nHello ${firstName}, your ${role} account has been created.\n\nLogin: ${login}\nPassword: ${pass}\nPortal: https://zamifu.company\n\nPlease change your password after first login.`;
}

export function generateResultsSMS(
  parentName: string,
  studentName: string,
  termName: string,
  average: string,
  position?: string
): string {
  const posLine = position ? `\nPosition: ${position}` : '';
  return `Zamifu Analytics: Results Notification\n\nDear ${parentName},\n${studentName}'s ${termName} results are now available.\nAverage: ${average}%${posLine}\n\nLogin to view full report: https://zamifu.company`;
}

export function generateAnnouncementSMS(
  schoolName: string,
  message: string
): string {
  return `Zamifu Analytics: ${schoolName}\n\n${message}`;
}

export function generatePasswordResetSMS(otp: string): string {
  return `Zamifu Analytics: Password Reset\n\nYour OTP code is: ${otp}\n\nThis code expires in 10 minutes.\n\nIf you did not request this, please ignore.`;
}

// ─── SMS Templates ───────────────────────────────────────────────────────────

export const SMS_TEMPLATES = {
  welcomeSchoolAdmin: (firstName: string, email: string, password?: string, schoolName?: string) =>
    generateWelcomeSMS(firstName, 'School Admin', email, password || 'SchoolAdmin@2025', schoolName),

  welcomeTeacher: (firstName: string, email: string, password?: string, schoolName?: string) =>
    generateWelcomeSMS(firstName, 'Teacher', email, password || 'Teacher@2025', schoolName),

  welcomeParent: (firstName: string, email: string, password?: string, schoolName?: string) =>
    generateWelcomeSMS(firstName, 'Parent', email, password || 'Parent@2025', schoolName),

  welcomeStudent: (firstName: string, email: string, admissionNumber: string, schoolName?: string) =>
    generateWelcomeSMS(firstName, 'Student', email, `${admissionNumber}@2025`, schoolName),

  passwordResetOTP: (otp: string) =>
    generatePasswordResetSMS(otp),

  passwordResetSuccess: () =>
    'Zamifu Analytics: Your password has been reset successfully. If you did not make this change, contact support.',

  resultsToParent: (
    studentName: string,
    className: string,
    subjects: Array<{ name: string; marks: number; grade: string; rawMarks?: number; outOf?: number }>,
    totalPoints: number,
    totalPossible: number,
    rank: number,
    totalStudents: number,
    comment: string,
    classData?: ResultsSmsClassData,
    marksSummary?: { totalMarks?: number; totalPossibleMarks?: number },
  ) => {
    const subjectLines = subjects.map(s => `${s.name}: ${s.marks}% - ${s.grade}`).join('\n');
    const totalMarks = marksSummary?.totalMarks ?? subjects.reduce((sum, subject) => sum + Number(subject.rawMarks ?? subject.marks), 0);
    const totalPossibleMarks = marksSummary?.totalPossibleMarks ?? subjects.reduce((sum, subject) => sum + Number(subject.outOf ?? 100), 0);
    const averagePercentage = totalPossibleMarks > 0
      ? Math.round((totalMarks / totalPossibleMarks) * 100)
      : subjects.length > 0
        ? Math.round(subjects.reduce((sum, subject) => sum + subject.marks, 0) / subjects.length)
        : 0;
    const band = getSchoolLevelBand(classData || { name: className });
    const gradeInfo = calculateGradeForClass(averagePercentage, classData || { name: className });
    const averageGrade = 'subLevel' in gradeInfo && gradeInfo.subLevel
      ? gradeInfo.subLevel
      : gradeInfo.grade;
    const learnerLevel = getLearnerLevelLabel(classData, className);
    // Total Points: Junior (Grade 7-9) and Senior (Grade 10-12) use points;
    // Primary (PP1-Grade 6) uses total marks, so no points line there.
    const pointsLine = band !== 'primary' && totalPossible > 0
      ? `Total Points: ${totalPoints}/${totalPossible}\n`
      : '';
    const rankLine = rank > 0 && totalStudents > 0 ? `Class Rank: ${rank}/${totalStudents}\n` : '';
    const commentLine = comment.trim() ? `\n${comment.trim()}\n` : '';

    return `Zamifu Analytics\n\nResults for ${studentName} - ${learnerLevel}\n\nLearning Areas:\n${subjectLines}\n\nSummary:\nTotal Marks: ${totalMarks}/${totalPossibleMarks}\nMean: ${averagePercentage}%\nMean Grade: ${averageGrade} (${gradeInfo.descriptor})\n${pointsLine}${rankLine}${commentLine}\nView Full Results:\nhttps://zamifu.company`;
  },

  announcement: (schoolName: string, message: string) =>
    generateAnnouncementSMS(schoolName, message),

  customMessage: (message: string) =>
    `Zamifu Analytics\n\n${message}`,
};

/**
 * Get default password for a role
 */
export function getDefaultPassword(role: string, admissionNumber?: string): string {
  switch (role) {
    case 'school_admin': return 'SchoolAdmin@2025';
    case 'teacher': return 'Teacher@2025';
    case 'student': return admissionNumber ? `${admissionNumber}@2025` : 'Student@2025';
    case 'parent': return 'Parent@2025';
    case 'reseller': return '123456789';
    default: return 'Default@2025';
  }
}

/**
 * Request a password reset OTP via SMS
 */
export interface PasswordResetAccountSummary {
  id: string;
  display_name: string;
  role: string;
  masked_email: string | null;
}

async function callPhoneResetFunction(body: Record<string, unknown>): Promise<any> {
  const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://naihzzlszvrkxrxogsuz.supabase.co';
  const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXAiLCJpYXQiOjE3NzkzMTI1NDIsImV4cCI6MjA5NDg4ODU0Mn0.aMqkjlgMAWxXQAJ1hkCiE9NldaoqNO3oid8CV7xUgTM';

  const response = await fetch(`${SUPABASE_URL}/functions/v1/send-sms`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_ANON_KEY,
    },
    body: JSON.stringify(body),
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Phone reset request failed');
  return result;
}

export async function lookupPasswordResetAccounts(phone: string): Promise<{
  success: boolean;
  message: string;
  accounts: PasswordResetAccountSummary[];
}> {
  return callPhoneResetFunction({ action: 'lookup', phone });
}

export async function requestPasswordResetOTP(phone: string, accountId: string): Promise<{
  success: boolean;
  message: string;
  account?: PasswordResetAccountSummary;
}> {
  return callPhoneResetFunction({ action: 'request', phone, account_id: accountId });
}

/**
 * Verify the OTP for password reset
 */
export async function verifyPasswordResetOTP(
  phone: string,
  otp: string,
  accountId: string
): Promise<{ success: boolean; user_id: string; message: string }> {
  return callPhoneResetFunction({ action: 'verify', phone, otp, account_id: accountId });
}

/**
 * Reset password after OTP verification
 */
export async function resetPasswordWithOTP(
  phone: string,
  otp: string,
  newPassword: string,
  accountId: string
): Promise<{ success: boolean; message: string }> {
  return callPhoneResetFunction({
    action: 'reset',
    phone,
    otp,
    account_id: accountId,
    new_password: newPassword,
  });
}
