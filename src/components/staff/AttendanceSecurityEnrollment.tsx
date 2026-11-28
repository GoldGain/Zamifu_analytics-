import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import {
  ATTENDANCE_CONSENT_TEXT,
  enrollmentIsCurrent,
  enrollAttendanceSecurity,
  getAttendanceSecurityStatus,
  hasRequiredEnrollment,
  isSignatureValid,
  requiresFace,
  requiresSignature,
  securityModeLabel,
  type AttendanceSecurityStatus,
  type AttendanceSignature,
} from '@/lib/attendanceSecurity';
import AttendanceSignaturePad from './AttendanceSignaturePad';
import LiveSelfieCapture from './LiveSelfieCapture';

type CaptureStep = 'face' | 'signature' | 'review';

function enrollmentLabel(enrolled: boolean, expiresAt: string | null): string {
  if (!enrollmentIsCurrent(enrolled, expiresAt)) return expiresAt && Date.parse(expiresAt) <= Date.now() ? 'Expired — re-enrollment required' : 'Not enrolled — enrollment required';
  return `Enrolled · expires ${new Date(expiresAt!).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export default function AttendanceSecurityEnrollment() {
  const { user } = useAuth();
  const [status, setStatus] = useState<AttendanceSecurityStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [step, setStep] = useState<CaptureStep | null>(null);
  const [selfie, setSelfie] = useState<string | null>(null);
  const [signature, setSignature] = useState<AttendanceSignature>([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const busyRef = useRef(false);
  const userIdRef = useRef(user?.id);
  userIdRef.current = user?.id;

  const clearCapture = () => {
    setStep(null);
    setSelfie(null);
    setSignature([]);
  };

  const loadStatus = useCallback(async () => {
    const requestedUserId = user?.id;
    if (!requestedUserId) { setLoading(false); setStatus(null); return; }
    setLoading(true);
    setError('');
    setStatus(null);
    try {
      const result = await getAttendanceSecurityStatus();
      if (userIdRef.current === requestedUserId) setStatus(result);
    } catch (err) {
      if (userIdRef.current === requestedUserId) setError(`Attendance security is unavailable. Enrollment and clock-in cannot continue until the service is ready. ${err instanceof Error ? err.message : 'Please try again later.'}`);
    } finally {
      if (userIdRef.current === requestedUserId) setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    setConsent(false);
    clearCapture();
    setSuccess('');
    void loadStatus();
  }, [loadStatus]);

  const startEnrollment = async () => {
    if (!consent || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      // Re-read the school's mode immediately before opening camera/signature input.
      const fresh = await getAttendanceSecurityStatus();
      setStatus(fresh);
      setSelfie(null);
      setSignature([]);
      setStep(requiresFace(fresh.mode) ? 'face' : 'signature');
    } catch (err) {
      setStatus(null);
      setError(`Attendance security could not be verified. Enrollment cannot continue. ${err instanceof Error ? err.message : 'Please try again later.'}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const saveEnrollment = async () => {
    if (!consent || !status || busyRef.current) return;
    if (requiresFace(status.mode) && !selfie) { setError('Capture a new selfie before saving enrollment.'); return; }
    if (requiresSignature(status.mode) && !isSignatureValid(signature)) { setError('Draw your full signature before saving enrollment.'); return; }
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await enrollAttendanceSecurity({
        consent: true,
        ...(requiresFace(status.mode) ? { selfie: selfie! } : {}),
        ...(requiresSignature(status.mode) ? { signature } : {}),
      });
      setStatus(result);
      clearCapture();
      setConsent(false);
      if (hasRequiredEnrollment(result)) {
        setSuccess('Attendance security enrollment saved. You can now clock in using the required verification steps. Re-enroll before your data expires.');
        toast.success('Attendance security enrollment saved');
      } else {
        setError('Your school’s requirements changed or enrollment is incomplete. Complete the currently required enrollment before clocking in.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enrollment was not saved. Please retry.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <section aria-label="Attendance security enrollment" className="rounded-2xl border border-blue-100 bg-white p-6 shadow-[4px_4px_0px_0px_rgba(37,99,235,0.12)]">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-100"><ShieldCheck className="h-5 w-5 text-blue-600" /></div>
          <div><h2 className="font-semibold text-[#111111]">Attendance Security Enrollment</h2><p className="text-xs text-gray-500">Required before secure staff clock-in</p></div>
        </div>
        <button type="button" aria-label="Refresh enrollment status" disabled={loading || busy || step !== null} onClick={() => void loadStatus()} className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:bg-gray-50 disabled:opacity-50"><RefreshCw className="h-4 w-4" /></button>
      </div>
      <p className="text-sm text-gray-600">Attendance facial images and signatures automatically expire after 90 days. You must re-enroll when they expire. These are separate from your profile photo and report-card signature. Facial images are captured for authorized School Admin review; this is not automated face recognition or liveness matching.</p>
      {loading && <p className="mt-4 flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Checking enrollment status…</p>}
      {status && !loading && <div className="mt-4 space-y-2 rounded-xl bg-gray-50 p-4 text-sm">
        <p className="font-semibold text-gray-900">School requirement: {securityModeLabel(status.mode)}</p>
        <p className="text-gray-600">Selfie: {enrollmentLabel(status.faceEnrolled, status.faceExpiresAt)}{!requiresFace(status.mode) && ' · not required in current mode'}</p>
        <p className="text-gray-600">Signature: {enrollmentLabel(status.signatureEnrolled, status.signatureExpiresAt)}{!requiresSignature(status.mode) && ' · not required in current mode'}</p>
        <p className={hasRequiredEnrollment(status) ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>{hasRequiredEnrollment(status) ? 'Ready for attendance verification' : 'Complete enrollment and consent before clock-in'}</p>
      </div>}
      {error && <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>{error}</span></p>}
      {success && <p role="status" className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /><span>{success}</span></p>}
      {status && !loading && <>
        <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-gray-800">
          <input type="checkbox" checked={consent} disabled={busy} onChange={(event) => { setConsent(event.target.checked); if (!event.target.checked) clearCapture(); }} className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600" />
          <span>{ATTENDANCE_CONSENT_TEXT}</span>
        </label>
        {!consent && <p className="mt-2 text-xs text-amber-700">Consent must be checked before the camera or signature pad can be opened.</p>}
        {step === null && <button type="button" onClick={() => void startEnrollment()} disabled={!consent || busy} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300">{busy && <Loader2 className="h-4 w-4 animate-spin" />}{hasRequiredEnrollment(status) ? 'Re-enroll required attendance data' : 'Start required enrollment'}</button>}
        {consent && step && <div className="mt-5 space-y-4 border-t border-gray-100 pt-4">
          <p className="text-sm font-bold text-gray-900">{step === 'face' ? 'Capture enrollment selfie' : step === 'signature' ? 'Draw enrollment signature' : 'Review enrollment selfie'}</p>
          {step === 'face' && <LiveSelfieCapture disabled={busy} onCapture={(image) => { setSelfie(image); setStep(requiresSignature(status.mode) ? 'signature' : 'review'); }} />}
          {selfie && step !== 'face' && <div className="flex items-center gap-3"><img src={selfie} alt="Newly captured enrollment selfie" className="h-20 w-20 rounded-xl border border-gray-200 object-cover" /><button type="button" disabled={busy} onClick={() => { setSelfie(null); setSignature([]); setStep('face'); }} className="text-xs font-semibold text-blue-600 hover:underline disabled:opacity-50">Retake selfie</button></div>}
          {step === 'signature' && <AttendanceSignaturePad onChange={setSignature} disabled={busy} />}
          <div className="flex flex-wrap gap-2">
            {step !== 'face' && <button type="button" onClick={() => void saveEnrollment()} disabled={busy || (requiresSignature(status.mode) && !isSignatureValid(signature)) || (requiresFace(status.mode) && !selfie)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-gray-300">{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save attendance enrollment</button>}
            <button type="button" disabled={busy} onClick={clearCapture} className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">Cancel enrollment</button>
          </div>
          <p className="text-xs text-gray-500">Nothing is saved until enrollment is confirmed by the server. Existing enrollment for a method not required by the current mode is retained.</p>
        </div>}
      </>}
    </section>
  );
}
