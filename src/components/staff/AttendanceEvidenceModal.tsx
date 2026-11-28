import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, ShieldCheck, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { callAttendanceSecurity } from '@/lib/attendanceSecurity';
import type { StaffAttendanceRecord } from '@/lib/staffAttendance';

type Evidence = {
  selfieUrl: string | null;
  signatureUrl: string | null;
  signatureScore: number | null;
  mode: 'face' | 'signature' | 'both';
  createdAt: string;
};

export default function AttendanceEvidenceModal({ record, staffName, onClose, onDeleted }: {
  record: StaffAttendanceRecord;
  staffName: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void callAttendanceSecurity<Evidence>({ action: 'review', recordId: record.id })
      .then((data) => { if (active) setEvidence(data); })
      .catch((err: unknown) => { if (active) setError(err instanceof Error ? err.message : 'Could not load attendance evidence.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [record.id]);

  const deleteRecord = async () => {
    setDeleting(true);
    setError('');
    try {
      await callAttendanceSecurity({ action: 'delete-record', recordId: record.id });
      toast.success('Attendance record and its selfie/signature files permanently deleted.');
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Deletion failed. Please retry.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Staff attendance evidence" onClick={() => { if (!deleting) onClose(); }}>
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900"><ShieldCheck className="h-5 w-5 text-blue-600" /> Attendance evidence</h2>
            <p className="mt-1 text-sm text-gray-600">{staffName} · {record.date}</p>
          </div>
          <button type="button" onClick={onClose} disabled={deleting} aria-label="Close evidence" className="rounded-lg p-2 hover:bg-gray-100"><X className="h-5 w-5" /></button>
        </div>
        <p className="mt-3 rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900">Private to active School Admins of this school. Biometric evidence is automatically deleted after 90 days. Images load only through this authenticated review; no public download links are created.</p>
        {loading && <p className="mt-5 flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading private evidence…</p>}
        {error && <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700"><AlertTriangle className="h-4 w-4 shrink-0" />{error}</p>}
        {!loading && evidence && <div className="mt-4 space-y-4">
          <p className="text-xs text-gray-500">Security mode: <strong className="text-gray-900">{evidence.mode === 'both' ? 'Face + Signature' : evidence.mode === 'face' ? 'Live selfie for admin review' : 'Signature'}</strong></p>
          {evidence.selfieUrl && <div><h3 className="mb-2 text-sm font-bold text-gray-900">Live selfie — admin review</h3><img src={evidence.selfieUrl} alt={`Attendance selfie for ${staffName}`} referrerPolicy="no-referrer" className="max-h-64 w-full rounded-xl border border-gray-200 object-contain" /><p className="mt-1 text-xs text-gray-500">This is captured evidence, not an automated face-recognition result.</p></div>}
          {evidence.signatureUrl && <div><h3 className="mb-2 text-sm font-bold text-gray-900">Captured signature</h3><img src={evidence.signatureUrl} alt="Attendance signature" referrerPolicy="no-referrer" className="h-36 w-full rounded-xl border border-gray-200 bg-white object-contain" /></div>}
          {evidence.signatureScore !== null && <p className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-900">Server signature match score: <strong>{Math.round(evidence.signatureScore * 100)}%</strong>. This is a stroke-similarity score, not proof of identity.</p>}
          {!evidence.selfieUrl && !evidence.signatureUrl && <p className="text-sm text-gray-500">No retained biometric files for this record (manual/legacy attendance or evidence past its retention period).</p>}
        </div>}
        <div className="mt-5 border-t border-gray-100 pt-4">
          {confirmDelete ? <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-3">
            <p className="text-sm text-red-900">Permanently delete this attendance record AND its selfie/signature files? This cannot be undone and will remove this day from the staff member’s attendance record.</p>
            <div className="flex flex-wrap gap-2"><button type="button" disabled={deleting} onClick={() => void deleteRecord()} className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">{deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Permanently delete</button><button type="button" disabled={deleting} onClick={() => setConfirmDelete(false)} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold">Cancel</button></div>
          </div> : <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-bold text-red-700 hover:bg-red-100"><Trash2 className="h-4 w-4" /> Delete Attendance Record</button>}
        </div>
      </div>
    </div>
  );
}
