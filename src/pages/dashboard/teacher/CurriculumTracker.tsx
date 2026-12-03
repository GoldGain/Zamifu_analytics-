/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect, react-hooks/preserve-manual-memoization, react-hooks/exhaustive-deps */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Circle, Clock3, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { supabaseUntyped } from '@/lib/supabase/client';
import { formatClassStream } from '@/lib/class-label';
import { coverageState, percent, statusForCoverage, weekFromTerm } from '@/lib/curriculum-tracker';

type Assignment = { id: string; class_id: string; subject_id: string; lessons_per_week?: number | null; classes?: any; subjects?: any };
type Term = { id: string; name: string; start_date: string; end_date: string; academic_year: string; is_current: boolean };
type Plan = { id: string; class_id: string; subject_id: string; curriculum_sub_strand_id: string; target_week: number; lessons_allocated: number | null; curriculum_sub_strands?: any };
type Coverage = { id?: string; plan_id: string; date_taught: string | null; teacher_id: string };

export default function TeacherCurriculumTracker() {
  const { user } = useAuth();
  const [teacher, setTeacher] = useState<any>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [term, setTerm] = useState<Term | null>(null);
  const [selectedAssignment, setSelectedAssignment] = useState('');
  const [plans, setPlans] = useState<Plan[]>([]);
  const [coverage, setCoverage] = useState<Coverage[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user?.id || !user.schoolId) return;
    setLoading(true);
    try {
      const [{ data: teacherRow }, { data: termRows }, { data: assignmentRows }] = await Promise.all([
        supabaseUntyped.from('teachers').select('id, first_name, last_name, profile_id').eq('profile_id', user.id).maybeSingle(),
        supabaseUntyped.from('terms').select('id, name, start_date, end_date, academic_year, is_current').eq('school_id', user.schoolId).order('start_date', { ascending: false }),
        supabaseUntyped.from('teacher_subject_assignments').select('id, class_id, subject_id, lessons_per_week, classes(id,name,stream,stream_name,level,grade_level), subjects(id,name)').eq('school_id', user.schoolId).eq('is_active', true).eq('teacher_id', teacher?.id || user.id),
      ]);
      const teacherValue = teacherRow || null;
      setTeacher(teacherValue);
      const termValue = ((termRows || []) as Term[]).find((item) => item.is_current) || (termRows || [])[0] || null;
      setTerms((termRows || []) as Term[]);
      setTerm(termValue);
      let rows = (assignmentRows || []) as Assignment[];
      if (!rows.length && teacherValue?.id && teacherValue.id !== user.id) {
        const fallback = await supabaseUntyped.from('teacher_subject_assignments').select('id, class_id, subject_id, lessons_per_week, classes(id,name,stream,stream_name,level,grade_level), subjects(id,name)').eq('school_id', user.schoolId).eq('is_active', true).eq('teacher_id', teacherValue.id);
        rows = (fallback.data || []) as Assignment[];
      }
      setAssignments(rows);
      setSelectedAssignment((current) => current || rows[0]?.id || '');
    } catch (error: any) {
      toast.error(error.message || 'Could not load your curriculum tracker');
    } finally { setLoading(false); }
  }, [user?.id, user?.schoolId, teacher?.id]);

  useEffect(() => { load(); }, [load]);

  const selected = assignments.find((item) => item.id === selectedAssignment) || assignments[0];
  useEffect(() => {
    if (!selected || !term || !user?.schoolId) { setPlans([]); setCoverage([]); return; }
    (async () => {
      const [{ data: planRows, error: plansError }, { data: coverageRows, error: coverageError }] = await Promise.all([
        supabaseUntyped.from('curriculum_tracker_plans').select('id,class_id,subject_id,curriculum_sub_strand_id,target_week,lessons_allocated,curriculum_sub_strands(id,sub_strand_name,curriculum_strands(strand_name))').eq('school_id', user.schoolId).eq('class_id', selected.class_id).eq('subject_id', selected.subject_id).eq('term_id', term.id).order('target_week').order('id'),
        supabaseUntyped.from('curriculum_coverage').select('id,plan_id,date_taught,teacher_id').eq('school_id', user.schoolId).eq('term_id', term.id).eq('teacher_id', teacher?.id || user.id),
      ]);
      if (plansError) toast.error(plansError.message);
      if (coverageError) toast.error(coverageError.message);
      setPlans((planRows || []) as Plan[]);
      setCoverage((coverageRows || []) as Coverage[]);
    })();
  }, [selected?.id, term?.id, user?.schoolId, teacher?.id, user?.id]);

  const currentWeek = term ? weekFromTerm(term.start_date) : 1;
  const coverageByPlan = useMemo(() => new Map(coverage.map((item) => [item.plan_id, item])), [coverage]);
  const taught = plans.filter((plan) => coverageByPlan.get(plan.id)?.date_taught).length;
  const overdue = plans.filter((plan) => coverageState(plan.target_week, coverageByPlan.get(plan.id)?.date_taught, currentWeek) === 'overdue').length;
  const overall = percent(taught, plans.length);
  const status = statusForCoverage(taught, plans.length, overdue);

  const markTaught = async (plan: Plan) => {
    if (!teacher?.id || !selected || !term) { toast.error('Teacher profile is not ready'); return; }
    setSaving(plan.id);
    const existing = coverageByPlan.get(plan.id);
    const date = existing?.date_taught ? null : new Date().toISOString().slice(0, 10);
    const payload = { id: existing?.id, school_id: user?.schoolId, plan_id: plan.id, teacher_id: teacher.id, class_id: selected.class_id, subject_id: selected.subject_id, curriculum_sub_strand_id: plan.curriculum_sub_strand_id, term_id: term.id, date_taught: date, marked_at: date ? new Date().toISOString() : null };
    const { data, error } = await supabaseUntyped.from('curriculum_coverage').upsert(payload, { onConflict: 'plan_id,teacher_id' }).select('id,plan_id,date_taught,teacher_id').single();
    setSaving(null);
    if (error) { toast.error(error.message); return; }
    setCoverage((current) => [...current.filter((item) => item.plan_id !== plan.id), data as Coverage]);
    toast.success(date ? 'Topic marked as taught' : 'Topic returned to pending');
  };

  if (loading) return <div className="flex items-center justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-blue-600" /></div>;
  const classLabel = selected?.classes ? formatClassStream(selected.classes) : 'your assigned class';
  const subjectLabel = selected?.subjects?.name || 'your learning area';
  return <div className="space-y-6 max-w-6xl mx-auto">
    <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4"><div><p className="text-sm text-blue-600 font-semibold">Teacher Portal</p><h1 className="text-3xl font-bold text-gray-900">My Curriculum Tracker</h1><p className="text-gray-600 mt-1">Good day, {teacher?.first_name || user?.firstName || 'Teacher'} — track {subjectLabel} for {classLabel}.</p></div><button onClick={load} className="inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold"><RefreshCw className="w-4 h-4" /> Refresh</button></div>
    <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_2fr] gap-5"><div className="rounded-2xl bg-white border p-5 flex items-center gap-5"><div className="relative w-28 h-28"><svg className="w-28 h-28 -rotate-90"><circle cx="56" cy="56" r="48" fill="none" stroke="#e5e7eb" strokeWidth="10" /><circle cx="56" cy="56" r="48" fill="none" stroke={status.tone === 'green' ? '#10b981' : status.tone === 'yellow' ? '#f59e0b' : '#ef4444'} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${overall * 3.02} 302`} /></svg><span className="absolute inset-0 flex items-center justify-center text-2xl font-bold">{overall}%</span></div><div><p className="text-sm text-gray-500">{term?.name || 'Current term'} · Week {currentWeek}</p><p className={`mt-2 inline-flex rounded-full px-3 py-1 text-sm font-semibold ${status.tone === 'green' ? 'bg-emerald-100 text-emerald-700' : status.tone === 'yellow' ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700'}`}>{status.label}</p><p className="text-sm text-gray-600 mt-2">{taught} of {plans.length} mapped sub-strands taught</p></div></div><div className="rounded-2xl bg-blue-50 border border-blue-100 p-5"><div className="grid grid-cols-1 md:grid-cols-2 gap-4"><label className="text-sm font-semibold text-gray-700">Class and subject<select value={selectedAssignment?.id || selectedAssignment} onChange={(event) => setSelectedAssignment(event.target.value)} className="mt-2 w-full rounded-xl border bg-white px-3 py-3 font-normal">{assignments.map((item) => <option key={item.id} value={item.id}>{formatClassStream(item.classes)} · {item.subjects?.name}</option>)}</select></label><label className="text-sm font-semibold text-gray-700">Term<select value={term?.id || ''} onChange={(event) => setTerm(terms.find((item) => item.id === event.target.value) || null)} className="mt-2 w-full rounded-xl border bg-white px-3 py-3 font-normal">{terms.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.academic_year}</option>)}</select></label></div></div></div>
    {!plans.length ? <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900"><p className="font-semibold">No week mapping has been assigned for this class and subject.</p><p className="text-sm mt-1">Ask your school administrator to open Curriculum Tracker and assign target weeks.</p></div> : <div className="rounded-2xl bg-white border overflow-hidden"><div className="p-5 border-b flex items-center justify-between"><div><h2 className="font-bold text-lg">{subjectLabel} coverage</h2><p className="text-sm text-gray-500">Target week is based on the school’s active term calendar.</p></div><div className="text-sm text-red-600 font-semibold">{overdue} overdue</div></div><div className="divide-y">{plans.map((plan) => { const item = plan.curriculum_sub_strands; const taughtDate = coverageByPlan.get(plan.id)?.date_taught; const state = coverageState(plan.target_week, taughtDate, currentWeek); return <div key={plan.id} className={`p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4 ${state === 'overdue' ? 'bg-red-50' : ''}`}><div className="flex items-start gap-3"><div className="mt-1">{state === 'taught' ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : state === 'overdue' ? <Clock3 className="w-5 h-5 text-red-600" /> : <Circle className="w-5 h-5 text-gray-400" />}</div><div><p className="font-semibold text-gray-900">{item?.curriculum_strands?.strand_name || 'Curriculum'} · {item?.sub_strand_name || 'Sub-strand'}</p><p className="text-sm text-gray-500">Target Week {plan.target_week}{plan.lessons_allocated ? ` · ${plan.lessons_allocated} lessons` : ''}{taughtDate ? ` · taught ${new Date(`${taughtDate}T00:00:00`).toLocaleDateString()}` : ''}</p></div></div><div className="flex items-center gap-3"><span className={`rounded-full px-3 py-1 text-xs font-bold ${state === 'taught' ? 'bg-emerald-100 text-emerald-700' : state === 'overdue' ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'}`}>{state === 'taught' ? 'Taught' : state === 'overdue' ? `Overdue · ${currentWeek - plan.target_week}w` : 'Pending'}</span><button onClick={() => markTaught(plan)} disabled={saving === plan.id} className="rounded-xl bg-gray-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{saving === plan.id ? 'Saving…' : taughtDate ? 'Undo taught' : 'Mark as taught'}</button></div></div>; })}</div></div>}
  </div>;
}
