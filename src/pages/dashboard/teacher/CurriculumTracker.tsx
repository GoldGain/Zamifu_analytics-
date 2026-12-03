/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect, react-hooks/preserve-manual-memoization, react-hooks/exhaustive-deps */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, BookOpen, CheckCircle2, Circle, Clock3, Loader2, RefreshCw, Target } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { supabaseUntyped } from '@/lib/supabase/client';
import { formatClassStream } from '@/lib/class-label';
import { coverageState, currentTermWeek, formatDate, overdueWeeks, percent, statusForCoverage } from '@/lib/curriculum-tracker';

type Assignment = { id: string; class_id: string; subject_id: string; classes?: any; subjects?: any };
type Term = { id: string; name: string; start_date: string; end_date: string; academic_year: string; is_current: boolean };
type Plan = { id: string; class_id: string; subject_id: string; curriculum_sub_strand_id: string; target_week: number; lessons_allocated: number | null; curriculum_sub_strands?: any };
type Coverage = { id?: string; plan_id: string; date_taught: string | null; teacher_id: string };

const tone = { green: 'bg-emerald-50 text-emerald-700 ring-emerald-200', yellow: 'bg-amber-50 text-amber-700 ring-amber-200', red: 'bg-red-50 text-red-700 ring-red-200' };

export default function TeacherCurriculumTracker() {
  const { user } = useAuth();
  const [teacher, setTeacher] = useState<any>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [term, setTerm] = useState<Term | null>(null);
  const [selectedAssignment, setSelectedAssignment] = useState('');
  const [plans, setPlans] = useState<Plan[]>([]);
  const [coverage, setCoverage] = useState<Coverage[]>([]);
  const [view, setView] = useState<'all' | 'overdue' | 'pending' | 'taught'>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!user?.id || !user.schoolId) return;
    if (quiet) setRefreshing(true); else setLoading(true);
    try {
      const { data: teacherRow, error: teacherError } = await supabaseUntyped.from('teachers').select('id, first_name, last_name, profile_id').eq('profile_id', user.id).maybeSingle();
      if (teacherError) throw teacherError;
      const teacherId = teacherRow?.id || user.id;
      const [{ data: termRows, error: termError }, { data: assignmentRows, error: assignmentError }] = await Promise.all([
        supabaseUntyped.from('terms').select('id,name,start_date,end_date,academic_year,is_current').eq('school_id', user.schoolId).order('start_date', { ascending: false }),
        supabaseUntyped.from('teacher_subject_assignments').select('id,class_id,subject_id,classes(id,name,stream,stream_name,level,grade_level),subjects(id,name)').eq('school_id', user.schoolId).eq('is_active', true).eq('teacher_id', teacherId),
      ]);
      if (termError) throw termError;
      if (assignmentError) throw assignmentError;
      const nextTerms = (termRows || []) as Term[];
      const nextAssignments = (assignmentRows || []) as Assignment[];
      setTeacher(teacherRow);
      setTerms(nextTerms);
      setTerm((current) => current && nextTerms.some((item) => item.id === current.id) ? current : nextTerms.find((item) => item.is_current) || nextTerms[0] || null);
      setAssignments(nextAssignments);
      setSelectedAssignment((current) => current && nextAssignments.some((item) => item.id === current) ? current : nextAssignments[0]?.id || '');
    } catch (error: any) { toast.error(error.message || 'Could not load your curriculum tracker'); } finally { setLoading(false); setRefreshing(false); }
  }, [user?.id, user?.schoolId]);

  useEffect(() => { load(); }, [load]);
  const selected = assignments.find((item) => item.id === selectedAssignment) || assignments[0];

  useEffect(() => {
    if (!selected || !term || !user?.schoolId) { setPlans([]); setCoverage([]); return; }
    let active = true;
    (async () => {
      const teacherId = teacher?.id || user.id;
      const [{ data: planRows, error: plansError }, { data: coverageRows, error: coverageError }] = await Promise.all([
        supabaseUntyped.from('curriculum_tracker_plans').select('id,class_id,subject_id,curriculum_sub_strand_id,target_week,lessons_allocated,curriculum_sub_strands(id,sub_strand_name,curriculum_strands(strand_name))').eq('school_id', user.schoolId).eq('class_id', selected.class_id).eq('subject_id', selected.subject_id).eq('term_id', term.id).order('target_week').order('id'),
        supabaseUntyped.from('curriculum_coverage').select('id,plan_id,date_taught,teacher_id').eq('school_id', user.schoolId).eq('term_id', term.id).eq('teacher_id', teacherId),
      ]);
      if (plansError) toast.error(plansError.message);
      if (coverageError) toast.error(coverageError.message);
      if (active) { setPlans((planRows || []) as Plan[]); setCoverage((coverageRows || []) as Coverage[]); }
    })();
    return () => { active = false; };
  }, [selected?.id, term?.id, user?.schoolId, user?.id, teacher?.id]);

  const currentWeek = term ? currentTermWeek(term) : 1;
  const coverageByPlan = useMemo(() => new Map(coverage.map((item) => [item.plan_id, item])), [coverage]);
  const rows = useMemo(() => plans.map((plan) => ({ plan, coverage: coverageByPlan.get(plan.id), state: coverageState(plan.target_week, coverageByPlan.get(plan.id)?.date_taught, currentWeek) })), [plans, coverageByPlan, currentWeek]);
  const taught = rows.filter((item) => item.state === 'taught').length;
  const overdue = rows.filter((item) => item.state === 'overdue').length;
  const pending = rows.filter((item) => item.state === 'pending').length;
  const overall = percent(taught, plans.length);
  const status = statusForCoverage(taught, plans.length, overdue);
  const visibleRows = view === 'all' ? rows : rows.filter((item) => item.state === view);
  const classLabel = selected?.classes ? formatClassStream(selected.classes) : 'your assigned class';
  const subjectLabel = selected?.subjects?.name || 'your learning area';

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
    toast.success(date ? 'Coverage recorded for today' : 'Topic returned to pending');
  };

  if (loading) return <div className="flex min-h-[420px] items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-blue-600" /></div>;
  return <div className="mx-auto max-w-7xl space-y-6 pb-10">
    <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#102a43] via-[#164e63] to-[#0f766e] p-6 text-white shadow-xl md:p-8">
      <div className="absolute -right-16 -top-20 h-64 w-64 rounded-full bg-white/10 blur-2xl" />
      <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end"><div><p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-cyan-200">Teacher workspace · curriculum intelligence</p><h1 className="text-3xl font-bold tracking-tight md:text-4xl">My Curriculum Tracker</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-cyan-50">Stay ahead of the syllabus, record what you have taught, and see exactly what needs attention before the week closes.</p></div><button onClick={() => load(true)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold backdrop-blur hover:bg-white/20"><RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh tracker</button></div>
    </section>
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><span className="text-sm font-semibold text-slate-500">Current term</span><BookOpen className="h-5 w-5 text-blue-600" /></div><p className="mt-3 text-xl font-bold text-slate-900">{term?.name || 'No term selected'}</p><p className="mt-1 text-xs text-slate-500">Week {currentWeek} · {term?.academic_year || ''}</p></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><span className="text-sm font-semibold text-slate-500">Mapped topics</span><Target className="h-5 w-5 text-indigo-600" /></div><p className="mt-3 text-3xl font-bold text-slate-900">{plans.length}</p><p className="mt-1 text-xs text-slate-500">{subjectLabel} · {classLabel}</p></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><span className="text-sm font-semibold text-slate-500">Completed</span><CheckCircle2 className="h-5 w-5 text-emerald-600" /></div><p className="mt-3 text-3xl font-bold text-emerald-700">{taught}</p><p className="mt-1 text-xs text-slate-500">{overall}% of mapped coverage</p></div>
      <div className={`rounded-2xl border p-5 shadow-sm ${overdue ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-white'}`}><div className="flex items-center justify-between"><span className={`text-sm font-semibold ${overdue ? 'text-red-700' : 'text-slate-500'}`}>Needs attention</span><AlertCircle className={`h-5 w-5 ${overdue ? 'text-red-600' : 'text-slate-400'}`} /></div><p className={`mt-3 text-3xl font-bold ${overdue ? 'text-red-700' : 'text-slate-900'}`}>{overdue}</p><p className={`mt-1 text-xs ${overdue ? 'text-red-600' : 'text-slate-500'}`}>{overdue ? 'Overdue target weeks' : 'No overdue topics'}</p></div>
    </section>
    <section className="grid gap-5 lg:grid-cols-[1.1fr_2fr]">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><div className="flex items-center gap-5"><div className="relative h-32 w-32 shrink-0"><svg className="h-32 w-32 -rotate-90"><circle cx="64" cy="64" r="52" fill="none" stroke="#e2e8f0" strokeWidth="12" /><circle cx="64" cy="64" r="52" fill="none" stroke={status.tone === 'green' ? '#10b981' : status.tone === 'yellow' ? '#f59e0b' : '#ef4444'} strokeWidth="12" strokeLinecap="round" strokeDasharray={`${overall * 3.267} 327`} /></svg><span className="absolute inset-0 flex items-center justify-center text-2xl font-bold text-slate-900">{overall}%</span></div><div><p className="text-xs font-bold uppercase tracking-wider text-slate-500">Your pace</p><span className={`mt-2 inline-flex rounded-full px-3 py-1 text-sm font-bold ring-1 ${tone[status.tone]}`}>{status.label}</span><p className="mt-3 text-sm leading-5 text-slate-600">{taught} taught · {pending} pending · {overdue} overdue</p></div></div><div className="mt-6 grid grid-cols-3 gap-2 border-t border-slate-100 pt-5 text-center"><div><p className="text-lg font-bold text-red-600">{overdue}</p><p className="text-[11px] font-semibold uppercase text-slate-400">Overdue</p></div><div><p className="text-lg font-bold text-amber-600">{pending}</p><p className="text-[11px] font-semibold uppercase text-slate-400">Pending</p></div><div><p className="text-lg font-bold text-emerald-600">{taught}</p><p className="text-[11px] font-semibold uppercase text-slate-400">Taught</p></div></div></div>
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6"><div className="grid gap-4 md:grid-cols-2"><label className="text-xs font-bold uppercase tracking-wider text-slate-500">Class and learning area<select value={selected?.id || selectedAssignment} onChange={(event) => setSelectedAssignment(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium normal-case text-slate-800 outline-none focus:border-blue-500">{assignments.length ? assignments.map((item) => <option key={item.id} value={item.id}>{formatClassStream(item.classes)} · {item.subjects?.name}</option>) : <option>No active assignments</option>}</select></label><label className="text-xs font-bold uppercase tracking-wider text-slate-500">Term<select value={term?.id || ''} onChange={(event) => setTerm(terms.find((item) => item.id === event.target.value) || null)} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium normal-case text-slate-800 outline-none focus:border-blue-500">{terms.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.academic_year}</option>)}</select></label></div><div className="mt-5 rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-900"><p className="font-bold">Week {currentWeek} checkpoint</p><p className="mt-1 text-blue-800">Topics with target weeks before this week appear as overdue until you record a teaching date.</p></div></div>
    </section>
    {!plans.length ? <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center"><Target className="mx-auto h-9 w-9 text-amber-600" /><p className="mt-3 font-bold text-amber-950">No syllabus mapping is available yet</p><p className="mt-1 text-sm text-amber-800">Ask your school administrator to map this learning area to term weeks.</p></div> : <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-col justify-between gap-4 border-b border-slate-100 p-5 md:flex-row md:items-center"><div><h2 className="text-xl font-bold text-slate-900">{subjectLabel} coverage plan</h2><p className="mt-1 text-sm text-slate-500">{classLabel} · {term?.name} · ordered by target week</p></div><div className="flex flex-wrap gap-2">{(['all', 'overdue', 'pending', 'taught'] as const).map((filter) => <button key={filter} onClick={() => setView(filter)} className={`rounded-full px-3 py-1.5 text-xs font-bold capitalize ${view === filter ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{filter} {filter === 'all' ? plans.length : filter === 'overdue' ? overdue : filter === 'pending' ? pending : taught}</button>)}</div></div><div className="divide-y divide-slate-100">{visibleRows.map(({ plan, coverage: item, state }) => { const strand = plan.curriculum_sub_strands; return <div key={plan.id} className={`flex flex-col gap-4 p-5 transition-colors md:flex-row md:items-center md:justify-between ${state === 'overdue' ? 'bg-red-50/80' : 'hover:bg-slate-50'}`}><div className="flex min-w-0 items-start gap-3"><div className="mt-0.5">{state === 'taught' ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : state === 'overdue' ? <Clock3 className="h-5 w-5 text-red-600" /> : <Circle className="h-5 w-5 text-slate-300" />}</div><div className="min-w-0"><p className="font-bold text-slate-900">{strand?.curriculum_strands?.strand_name || 'Curriculum'} <span className="font-normal text-slate-400">/</span> {strand?.sub_strand_name || 'Sub-strand'}</p><p className="mt-1 text-sm text-slate-500">Target week {plan.target_week}{plan.lessons_allocated ? ` · ${plan.lessons_allocated} lessons` : ''}{item?.date_taught ? ` · recorded ${formatDate(item.date_taught)}` : ''}</p>{state === 'overdue' && <p className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-red-700"><AlertCircle className="h-3.5 w-3.5" /> {overdueWeeks(plan.target_week, currentWeek)} week{overdueWeeks(plan.target_week, currentWeek) === 1 ? '' : 's'} behind target</p>}</div></div><div className="flex shrink-0 items-center gap-3"><span className={`rounded-full px-3 py-1.5 text-xs font-bold ${state === 'taught' ? 'bg-emerald-100 text-emerald-700' : state === 'overdue' ? 'bg-red-100 text-red-700 ring-1 ring-red-200' : 'bg-slate-100 text-slate-600'}`}>{state === 'taught' ? 'Taught' : state === 'overdue' ? 'OVERDUE' : 'Pending'}</span><button onClick={() => markTaught(plan)} disabled={saving === plan.id} className={`rounded-xl px-3 py-2 text-xs font-bold text-white shadow-sm transition ${state === 'taught' ? 'bg-slate-700 hover:bg-slate-800' : 'bg-blue-600 hover:bg-blue-700'} disabled:opacity-50`}>{saving === plan.id ? 'Saving…' : state === 'taught' ? 'Undo' : 'Mark taught'}</button></div></div>; })}</div>{visibleRows.length === 0 && <div className="p-10 text-center text-sm text-slate-500">No topics match this filter.</div>}</section>}
  </div>;
}
