import { useState, useEffect } from 'react';
import { activateAssessment, deactivateAssessment, deactivateSameScopeActives } from '@/lib/assessment-active';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Plus, Trash2, Edit2, CheckCircle, XCircle, Calendar, BookOpen, Loader2, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { formatClassStream } from '@/lib/class-label';

type AssessmentTargetType = 'school' | 'grade' | 'class';

interface Exam {
  id: string;
  name: string;
  type: string;
  term_id: string | null;
  start_date: string | null;
  end_date: string | null;
  weightage: number | null;
  is_active: boolean;
  created_at: string;
  target_type?: AssessmentTargetType | null;
  target_class_id?: string | null;
  target_grade_level?: number | null;
  sequence_order?: number | null;
  terms?: { name: string } | null;
}

interface Term {
  id: string;
  name: string;
  academic_year: string;
}

interface ClassOption {
  id: string;
  name: string;
  stream?: string | null;
  grade_level?: number | null;
  level?: number | null;
}

interface AssessmentForm {
  name: string;
  type: string;
  term_id: string;
  start_date: string;
  end_date: string;
  weightage: string;
  target_type: AssessmentTargetType;
  target_class_id: string;
  target_grade_level: string;
  result_input_type: 'marks' | 'points';
}

const EXAM_TYPES = [
  'Opener',
  'Mid Term',
  'End Term',
  'KJSEA',
  'CAT',
  'Mock',
  'Pre-Mock',
  'Trial Exam',
  'Holiday Assignment',
  'Weekly Assessment',
  'Revision Test',
  // Issue 5: Added Formative and Summative assessment types
  'Formative Assessment',
  'Summative Assessment',
  'Custom',
];

const defaultForm: AssessmentForm = {
  name: '',
  type: 'Custom',
  term_id: '',
  start_date: '',
  end_date: '',
  weightage: '',
  target_type: 'school',
  target_class_id: '',
  target_grade_level: '',
  result_input_type: 'marks',
};

export default function Assessments() {
  const { user } = useAuth();
  const [exams, setExams] = useState<Exam[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingExam, setEditingExam] = useState<Exam | null>(null);
  const [form, setForm] = useState(defaultForm);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deletingResultsId, setDeletingResultsId] = useState<string | null>(null);
  const [arranging, setArranging] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);

  useEffect(() => {
    if (user?.schoolId) {
      fetchData();
    }
  }, [user?.schoolId, user?.id]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [{ data: termsData }, { data: classesData }] = await Promise.all([
        (supabase as any)
          .from('terms')
          .select('id, name, academic_year')
          .eq('school_id', user?.schoolId)
          .order('academic_year', { ascending: false }),
        (supabase as any)
          .from('classes')
          .select('id, name, stream, grade_level, level')
          .eq('school_id', user?.schoolId)
          .eq('is_active', true)
          .order('grade_level', { ascending: true })
          .order('level', { ascending: true }),
      ]);
      setTerms(termsData || []);
      setClasses(classesData || []);

      // Prefer embedded term name; fall back if PostgREST relationship is missing
      let examsData: any[] | null = null;
      const embedded = await (supabase as any)
        .from('school_exams')
        .select('*, terms(name)')
        .eq('school_id', user?.schoolId)
        .order('sequence_order', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false });
      if (embedded.error) {
        const plain = await (supabase as any)
          .from('school_exams')
          .select('*')
          .eq('school_id', user?.schoolId)
          .order('sequence_order', { ascending: true, nullsFirst: false })
          .order('created_at', { ascending: false });
        if (plain.error) throw plain.error;
        const termMap = Object.fromEntries((termsData || []).map((t: any) => [t.id, t.name]));
        examsData = (plain.data || []).map((e: any) => ({
          ...e,
          terms: e.term_id ? { name: termMap[e.term_id] || '' } : null,
        }));
      } else {
        examsData = embedded.data || [];
      }
      setExams(examsData || []);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load assessments');
    } finally {
      setLoading(false);
    }
  };

  const openCreate = () => {
    setEditingExam(null);
    setForm(defaultForm);
    setShowModal(true);
  };

  const openEdit = (exam: Exam) => {
    setEditingExam(exam);
    setForm({
      name: exam.name,
      type: exam.type || 'Custom',
      term_id: exam.term_id || '',
      start_date: exam.start_date || '',
      end_date: exam.end_date || '',
      weightage: exam.weightage != null ? String(exam.weightage) : '',
      target_type: exam.target_type || 'school',
      result_input_type: (exam as any).result_input_type === 'points' ? 'points' : 'marks',
      target_class_id: exam.target_class_id || '',
      target_grade_level: exam.target_grade_level != null ? String(exam.target_grade_level) : '',
    });
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('Assessment name is required');
      return;
    }
    if (form.target_type === 'class' && !form.target_class_id) {
      toast.error('Select the specific class for this assessment');
      return;
    }
    if (form.target_type === 'grade' && !form.target_grade_level) {
      toast.error('Select the grade for this assessment');
      return;
    }
    setSaving(true);
    try {
      const payload: any = {
        school_id: user?.schoolId,
        name: form.name.trim(),
        type: form.type,
        term_id: form.term_id || null,
        start_date: form.start_date || null,
        end_date: form.end_date || null,
        weightage: form.weightage ? parseFloat(form.weightage) : null,
        target_type: form.target_type,
        target_class_id: form.target_type === 'class' ? form.target_class_id : null,
        target_grade_level: form.target_type === 'grade' ? parseInt(form.target_grade_level, 10) : null,
        result_input_type: form.result_input_type,
        sequence_order: editingExam?.sequence_order ?? (exams.length + 1),
        is_active: editingExam ? editingExam.is_active : true,
        created_by: user?.id,
      };

      if (editingExam) {
        const { data: updatedData, error } = await (supabase as any)
          .from('school_exams')
          .update(payload)
          .eq('id', editingExam.id)
          .select('*, terms(name)');
        if (error) throw error;
        // Optimistic update
        if (updatedData && updatedData.length > 0) {
          setExams(prev => prev.map(e => e.id === editingExam.id ? updatedData[0] : e));
        }
        toast.success('Assessment updated successfully');
      } else {
        // Creating a new assessment auto-deactivates any other ACTIVE assessment in the same scope
        const deactResult = await deactivateSameScopeActives({
          schoolId: user?.schoolId,
          termId: form.term_id || null,
          targetType: form.target_type,
          targetClassId: form.target_type === 'class' ? form.target_class_id : null,
          targetGradeLevel: form.target_type === 'grade' ? parseInt(form.target_grade_level, 10) : null,
          actingUserId: user?.id,
        });
        if (deactResult.error) throw deactResult.error;
        payload.is_active = true;
        payload.activated_at = new Date().toISOString();
        const { data: newData, error } = await (supabase as any)
          .from('school_exams')
          .insert(payload)
          .select('*, terms(name)');
        if (error) throw error;
        // Optimistic update — add to list immediately
        if (newData && newData.length > 0) {
          setExams(prev => [newData[0], ...prev]);
        }
        toast.success('Assessment created successfully');
      }
      setShowModal(false);
      // Also refresh from DB to ensure consistency
      fetchData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to save assessment');
    } finally {
      setSaving(false);
    }
  };

  const saveAssessmentOrder = async () => {
    setSavingOrder(true);
    try {
      const ordered = [...exams].sort((a, b) => (Number(a.sequence_order || 999999) - Number(b.sequence_order || 999999)) || a.name.localeCompare(b.name));
      const results = await Promise.all(ordered.map((exam, index) =>
        (supabase as any).from('school_exams').update({ sequence_order: index + 1 }).eq('id', exam.id).eq('school_id', user?.schoolId).select('id, sequence_order').maybeSingle()
      ));
      const failed = results.find((result: any) => result.error);
      if (failed?.error) throw failed.error;
      const notPersisted = results.find((result: any, index: number) => !result.data || Number(result.data.sequence_order) !== index + 1);
      if (notPersisted) throw new Error('The updated order was not returned by the database. Check the sequence_order migration and your school access, then retry.');
      toast.success('Assessment order saved.');
      setArranging(false);
      await fetchData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to save assessment order');
    } finally {
      setSavingOrder(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this assessment? This cannot be undone.')) return;
    setDeletingId(id);
    try {
      const { count: resultCount, error: countError } = await (supabase as any)
        .from('results')
        .select('id', { count: 'exact', head: true })
        .eq('exam_id', id);
      if (countError) throw countError;
      if ((resultCount || 0) > 0) {
        throw new Error('Cannot delete assessment. Results exist for this assessment. Please delete results first.');
      }
      const { error } = await (supabase as any)
        .from('school_exams')
        .delete()
        .eq('id', id);
      if (error) throw error;
      toast.success('Assessment deleted');
      fetchData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete assessment');
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteResults = async (exam: Exam) => {
    if (!confirm(`Delete ALL results for "${exam.name}"? This removes every learner's marks for this assessment and cannot be undone.`)) return;
    setDeletingResultsId(exam.id);
    try {
      const { count, error: countError } = await (supabase as any).from('results').select('id', { count: 'exact', head: true }).eq('school_id', user?.schoolId).eq('exam_id', exam.id);
      if (countError) throw countError;
      if ((count || 0) === 0) { toast.info('No results exist for this assessment.'); setDeletingResultsId(null); return; }
      const { error } = await (supabase as any).from('results').delete().eq('school_id', user?.schoolId).eq('exam_id', exam.id);
      if (error) throw error;
      toast.success(`Deleted ${count} result(s) for "${exam.name}"`);
      fetchData();
    } catch (err: any) { toast.error(err.message || 'Failed to delete results'); }
    finally { setDeletingResultsId(null); }
  };

  const toggleActive = async (exam: Exam) => {
    try {
      if (exam.is_active) {
        // Manual deactivation: leaves the scope with NO active assessment
        const res = await deactivateAssessment(exam.id, user?.id);
        if (res.error) throw res.error;
        toast.success('Assessment deactivated');
      } else {
        // Manual activation: deactivates any other ACTIVE assessment in the same scope first
        const res = await activateAssessment(exam, user?.id);
        if (res.error) throw res.error;
        toast.success('Assessment activated');
      }
      fetchData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update assessment');
    }
  };

  const gradeOptions = Array.from(
    new Set(classes.map((classItem) => classItem.grade_level ?? classItem.level).filter((level): level is number => typeof level === 'number'))
  ).sort((a, b) => a - b);

  const getTargetLabel = (exam: Exam) => {
    const targetType = exam.target_type || 'school';
    if (targetType === 'class') {
      const targetClass = classes.find((classItem) => classItem.id === exam.target_class_id);
      return targetClass ? `Class: ${formatClassStream(targetClass)}` : 'Specific Class';
    }
    if (targetType === 'grade') return `Grade ${exam.target_grade_level}`;
    return 'Whole School';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Assessments</h1>
          <p className="text-sm text-gray-500 mt-1">Create and manage assessments for a specific class, grade, or the whole school</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setArranging(prev => !prev)} className="px-4 py-2 rounded-xl border border-violet-200 bg-violet-50 text-violet-700 text-sm font-medium hover:bg-violet-100">{arranging ? 'Cancel Arrange' : 'Arrange Assessments'}</button>
          <button onClick={openCreate} className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-xl text-sm font-medium hover:bg-blue-700 transition-colors"><Plus className="w-4 h-4" />Create Assessment</button>
        </div>
      </div>

      {/* Examples hint */}
      <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-blue-600 mt-0.5 flex-shrink-0" />
          <div>
            <p className="text-sm font-medium text-blue-800">You can create ANY assessment with ANY name</p>
            <p className="text-xs text-blue-600 mt-1">
              Examples: "Form 4 National Trial Exam", "CAT 1", "Holiday Assignment Test", "Weekly Assessment 3", "Mock Exams", "Pre-Mock", "Revision Tests", "End of Year Assessment"
            </p>
          </div>
        </div>
      </div>

      {/* Assessments list */}
      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
        </div>
      ) : exams.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-2xl border border-gray-100">
          <BookOpen className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500 font-medium">No assessments yet</p>
          <p className="text-sm text-gray-400 mt-1">Click "Create Assessment" to add your first one</p>
        </div>
      ) : (
        <div className="grid gap-4">
          {exams.map((exam) => (
            <div
              key={exam.id}
              className={`bg-white rounded-2xl border p-5 flex items-center justify-between gap-4 ${
                exam.is_active ? 'border-gray-100' : 'border-gray-200 opacity-60'
              }`}
            >
              <div className="flex items-start gap-4 flex-1 min-w-0">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                  exam.is_active ? 'bg-blue-100' : 'bg-gray-100'
                }`}>
                  <BookOpen className={`w-5 h-5 ${exam.is_active ? 'text-blue-600' : 'text-gray-400'}`} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold text-gray-900 truncate">{exam.name}</h3>
                    <span className="text-xs px-2 py-0.5 bg-gray-100 text-gray-600 rounded-full">{exam.type}</span>
                    <span className="text-xs px-2 py-0.5 bg-violet-100 text-violet-700 rounded-full">{getTargetLabel(exam)}</span>
                    {exam.is_active ? (
                      <span className="text-xs px-2 py-0.5 bg-green-100 text-green-700 rounded-full">Active</span>
                    ) : (
                      <span className="text-xs px-2 py-0.5 bg-gray-100 text-gray-500 rounded-full">Inactive</span>
                    )}
                  </div>
                  <div className="flex items-center gap-4 mt-1 text-xs text-gray-500 flex-wrap">
                    {exam.terms?.name && (
                      <span className="flex items-center gap-1">
                        <BookOpen className="w-3 h-3" />
                        {exam.terms.name}
                      </span>
                    )}
                    {exam.start_date && (
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {exam.start_date}
                        {exam.end_date && ` – ${exam.end_date}`}
                      </span>
                    )}
                    {exam.weightage != null && (
                      <span>Weight: {exam.weightage}%</span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                {arranging && (
                  <label className="flex items-center gap-2 text-xs text-violet-700">
                    Order
                    <input type="number" min="1" value={exam.sequence_order ?? ''} onChange={(event) => setExams(prev => prev.map(item => item.id === exam.id ? { ...item, sequence_order: Number(event.target.value) || null } : item))} className="w-16 rounded-lg border border-violet-200 px-2 py-1 text-center" />
                  </label>
                )}
                <button
                  onClick={() => toggleActive(exam)}
                  title={exam.is_active ? 'Deactivate' : 'Activate'}
                  className="p-2 rounded-lg hover:bg-gray-100 transition-colors"
                >
                  {exam.is_active ? (
                    <CheckCircle className="w-4 h-4 text-green-600" />
                  ) : (
                    <XCircle className="w-4 h-4 text-gray-400" />
                  )}
                </button>
                <button
                  onClick={() => openEdit(exam)}
                  className="p-2 rounded-lg hover:bg-blue-50 text-blue-600 transition-colors"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => handleDelete(exam.id)}
                  disabled={deletingId === exam.id}
                  className="p-2 rounded-lg hover:bg-red-50 text-red-500 transition-colors disabled:opacity-50"
                >
                  {deletingId === exam.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                </button>
                <button
                  onClick={() => handleDeleteResults(exam)}
                  disabled={deletingResultsId === exam.id}
                  title="Delete all results for this assessment"
                  className="px-3 py-1.5 rounded-lg bg-red-50 text-red-600 text-xs font-medium hover:bg-red-100 transition-colors disabled:opacity-50"
                >
                  {deletingResultsId === exam.id ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Delete Results'}
                </button>
              </div>
            </div>
          ))}
          {arranging && <button type="button" onClick={() => void saveAssessmentOrder()} disabled={savingOrder} className="justify-self-start rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{savingOrder ? 'Saving order…' : 'Save Assessment Order'}</button>}
        </div>
      )}

      {/* Create/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-start justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl my-8">
            <div className="p-6 border-b border-gray-100 sticky top-0 bg-white z-10">
              <h2 className="text-lg font-bold text-gray-900">
                {editingExam ? 'Edit Assessment' : 'Create New Assessment'}
              </h2>
              <p className="text-sm text-gray-500 mt-1">
                Give this assessment any name you want
              </p>
            </div>
            <div className="p-6 space-y-4 max-h-[calc(100vh-200px)] overflow-y-auto">
              {/* Name */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Assessment Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Form 4 National Trial Exam, CAT 1, Mock Exams..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Type */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Assessment Type</label>
                <select
                  value={form.type}
                  onChange={(e) => setForm({ ...form, type: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {EXAM_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>

              {/* Term */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Term (optional)</label>
                <select
                  value={form.term_id}
                  onChange={(e) => setForm({ ...form, term_id: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">No specific term</option>
                  {terms.map((t) => (
                    <option key={t.id} value={t.id}>{t.name} ({t.academic_year})</option>
                  ))}
                </select>
              </div>

              {/* Assessment scope */}
              <div className="space-y-3 rounded-xl border border-blue-100 bg-blue-50/50 p-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Create Assessment For</label>
                  <select
                    value={form.target_type}
                    onChange={(e) => setForm({
                      ...form,
                      target_type: e.target.value as AssessmentTargetType,
                      target_class_id: e.target.value === 'class' ? form.target_class_id : '',
                      target_grade_level: e.target.value === 'grade' ? form.target_grade_level : '',
                    })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                  >
                    <option value="school">Whole School — all classes</option>
                    <option value="grade">Specific Grade — every class in one grade</option>
                    <option value="class">Specific Class — one class only</option>
                  </select>
                </div>
                {form.target_type === 'class' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Class <span className="text-red-500">*</span></label>
                    <select
                      value={form.target_class_id}
                      onChange={(e) => setForm({ ...form, target_class_id: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                    >
                      <option value="">Select Class</option>
                      {classes.map((classItem) => (
                        <option key={classItem.id} value={classItem.id}>
                          {formatClassStream(classItem)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {form.target_type === 'grade' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Grade <span className="text-red-500">*</span></label>
                    <select
                      value={form.target_grade_level}
                      onChange={(e) => setForm({ ...form, target_grade_level: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                    >
                      <option value="">Select Grade</option>
                      {gradeOptions.map((grade) => <option key={grade} value={grade}>Grade {grade}</option>)}
                    </select>
                  </div>
                )}
                <p className="text-xs text-blue-700">
                  {form.target_type === 'school'
                    ? 'All teachers can select this assessment when entering results.'
                    : form.target_type === 'grade'
                      ? 'Only teachers entering results for the selected grade can select this assessment.'
                      : 'Only teachers entering results for the selected class can select this assessment.'}
                </p>
              </div>

              {/* Dates */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    value={form.start_date}
                    onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">End Date</label>
                  <input
                    type="date"
                    value={form.end_date}
                    onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Weightage */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Weightage % (optional)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={form.weightage}
                  onChange={(e) => setForm({ ...form, weightage: e.target.value })}
                  placeholder="e.g. 30"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Result input type — marks (0-100) or CBC points (1-8) */}
              <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">Result input type</label>
                <p className="text-xs text-gray-500 mb-3">
                  How teachers enter marks for this assessment. This drives grading, ranking and every summary.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { value: 'marks', title: 'Marks (0-100)', hint: 'Teacher enters raw marks; points are derived.' },
                    { value: 'points', title: 'Points (1-8)', hint: 'Teacher enters CBC points only; marks are hidden.' },
                  ] as const).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setForm({ ...form, result_input_type: option.value })}
                      className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                        form.result_input_type === option.value
                          ? 'border-blue-600 bg-white ring-2 ring-blue-500/30'
                          : 'border-gray-300 bg-white hover:border-gray-400'
                      }`}
                    >
                      <span className="block text-sm font-semibold text-gray-800">{option.title}</span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-gray-500">{option.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="p-6 border-t border-gray-100 flex gap-3 sticky bottom-0 bg-white z-10">
              <button
                onClick={() => setShowModal(false)}
                className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-xl text-sm font-medium hover:bg-blue-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {editingExam ? 'Update' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
