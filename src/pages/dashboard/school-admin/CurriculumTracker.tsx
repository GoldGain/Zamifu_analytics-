/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, ChevronRight, Download, Filter, Loader2, Plus, RefreshCw, Search, ShieldCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useAuth } from '@/contexts/AuthContext';
import { supabaseUntyped } from '@/lib/supabase/client';
import { formatClassStream } from '@/lib/class-label';
import { getClassGradeNumber } from '@/lib/grading';
import { coverageState, currentTermWeek, formatDate, overdueWeeks, percent, weeksInTerm } from '@/lib/curriculum-tracker';

type Term = { id: string; name: string; start_date: string; end_date: string; academic_year: string; is_current: boolean };
type Plan = { id: string; class_id: string; subject_id: string; term_id: string; target_week: number; curriculum_sub_strand_id: string; curriculum_sub_strands?: any };
type Assignment = { id: string; teacher_id: string; class_id: string; subject_id: string; teachers?: any; classes?: any; subjects?: any };
type Coverage = { plan_id: string; teacher_id: string; date_taught: string | null };
type AlertRow = { teacher_id: string; term_id: string; sent_at: string };
type Summary = { assignment: Assignment; expected: number; taught: number; pending: number; overdue: Plan[]; weeksBehind: number };

const initials = (teacher: any) => `${teacher?.first_name?.[0] || ''}${teacher?.last_name?.[0] || ''}`.toUpperCase() || 'T';

const resolveGradeNumber = (classRow: any) => getClassGradeNumber(classRow);

export default function SchoolAdminCurriculumTracker() {
  const { user } = useAuth();
  const [term, setTerm] = useState<Term | null>(null);
  const [terms, setTerms] = useState<Term[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [coverage, setCoverage] = useState<Coverage[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [recentAlerts, setRecentAlerts] = useState<AlertRow[]>([]);
  const [selectedTeacher, setSelectedTeacher] = useState<Summary | null>(null);
  const [search, setSearch] = useState('');
  const [showOnlyOverdue, setShowOnlyOverdue] = useState(true);
  const [mappingClass, setMappingClass] = useState('');
  const [mappingSubject, setMappingSubject] = useState('');
  const [mappingStartWeek, setMappingStartWeek] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingMapping, setSavingMapping] = useState(false);
  const [draftTargetWeeks, setDraftTargetWeeks] = useState<Record<string, number>>({});
  const [timelineSaving, setTimelineSaving] = useState(false);
  const [timelineSaved, setTimelineSaved] = useState(false);
  const [sending, setSending] = useState<string | null>(null);
  const schoolId = user?.schoolId;
  const selectedTermId = term?.id;

  const load = useCallback(async (quiet = false) => {
    if (!schoolId) return;
    if (quiet) setRefreshing(true); else setLoading(true);
    try {
      const [{ data: termRows, error: termError }, { data: planRows, error: planError }, { data: coverageRows, error: coverageError }, { data: assignmentRows, error: assignmentError }, { data: classRows }, { data: subjectRows }] = await Promise.all([
        supabaseUntyped.from('terms').select('id,name,start_date,end_date,academic_year,is_current').eq('school_id', schoolId).order('start_date', { ascending: false }),
        supabaseUntyped.from('curriculum_tracker_plans').select('id,class_id,subject_id,term_id,target_week,curriculum_sub_strand_id,curriculum_sub_strands(id,sub_strand_name,curriculum_strands(strand_name))').eq('school_id', schoolId),
        supabaseUntyped.from('curriculum_coverage').select('plan_id,teacher_id,date_taught').eq('school_id', schoolId),
        supabaseUntyped.from('teacher_subject_assignments').select('id,teacher_id,class_id,subject_id,teachers(id,first_name,last_name,profile_id),classes(id,name,stream,stream_name,level,grade_level),subjects(id,name)').eq('school_id', schoolId).eq('is_active', true),
        supabaseUntyped.from('classes').select('id,name,stream,stream_name,level,grade_level').eq('school_id', schoolId).eq('is_active', true).order('name'),
        supabaseUntyped.from('subjects').select('id,name').eq('school_id', schoolId).order('name'),
      ]);
      if (termError || planError || coverageError || assignmentError) throw termError || planError || coverageError || assignmentError;
      const nextTerms = (termRows || []) as Term[];
      const nextTerm = selectedTermId ? nextTerms.find((item) => item.id === selectedTermId) || nextTerms.find((item) => item.is_current) || nextTerms[0] || null : nextTerms.find((item) => item.is_current) || nextTerms[0] || null;
      const { data: alertRows } = nextTerm ? await supabaseUntyped.from('curriculum_warning_alerts').select('teacher_id,term_id,sent_at').eq('school_id', schoolId).eq('term_id', nextTerm.id).order('sent_at', { ascending: false }).limit(500) : { data: [] };
      const nextPlans = (planRows || []) as Plan[];
      const firstPlan = nextPlans.find((plan) => plan.term_id === nextTerm?.id);
      setTerms(nextTerms); setTerm(nextTerm); setPlans(nextPlans); setCoverage((coverageRows || []) as Coverage[]); setAssignments((assignmentRows || []) as Assignment[]); setClasses(classRows || []); setSubjects(subjectRows || []); setRecentAlerts((alertRows || []) as AlertRow[]);
      setMappingClass((current) => {
        const hasCurrentClass = (classRows || []).some((item: any) => item.id === current);
        return hasCurrentClass ? current : firstPlan?.class_id || '';
      });
      setMappingSubject((current) => {
        const hasCurrentSubject = (subjectRows || []).some((item: any) => item.id === current);
        return hasCurrentSubject
          ? current
          : nextPlans.find((plan) => plan.class_id === (mappingClass || firstPlan?.class_id))?.subject_id || firstPlan?.subject_id || '';
      });
    } catch (error: any) { toast.error(error.message || 'Could not load curriculum monitoring data'); } finally { setLoading(false); setRefreshing(false); }
  }, [schoolId, selectedTermId]);

  useEffect(() => { load(); }, [load]);
  const currentWeek = term ? currentTermWeek(term) : 1;
  const termPlans = useMemo(() => plans.filter((plan) => plan.term_id === term?.id), [plans, term?.id]);
  const coverageByKey = useMemo(() => new Map(coverage.map((item) => [`${item.plan_id}:${item.teacher_id}`, item])), [coverage]);
  const teacherSummaries = useMemo<Summary[]>(() => assignments.map((assignment) => {
    const ownPlans = termPlans.filter((plan) => plan.class_id === assignment.class_id && plan.subject_id === assignment.subject_id);
    const ownCoverage = ownPlans.map((plan) => coverageByKey.get(`${plan.id}:${assignment.teacher_id}`));
    const overdue = ownPlans.filter((plan, index) => coverageState(plan.target_week, ownCoverage[index]?.date_taught, currentWeek) === 'overdue');
    return { assignment, expected: ownPlans.length, taught: ownCoverage.filter((item) => Boolean(item?.date_taught)).length, pending: ownPlans.length - ownCoverage.filter((item) => Boolean(item?.date_taught)).length, overdue, weeksBehind: overdue.length ? Math.max(...overdue.map((item) => overdueWeeks(item.target_week, currentWeek))) : 0 };
  }), [assignments, termPlans, coverageByKey, currentWeek]);
  const expected = teacherSummaries.reduce((sum, item) => sum + item.expected, 0);
  const taught = teacherSummaries.reduce((sum, item) => sum + item.taught, 0);
  const overdueTotal = teacherSummaries.reduce((sum, item) => sum + item.overdue.length, 0);
  const mappingPlans = useMemo(() => termPlans.filter((plan) => plan.class_id === mappingClass && plan.subject_id === mappingSubject).sort((a, b) => a.target_week - b.target_week), [termPlans, mappingClass, mappingSubject]);
  useEffect(() => {
    setDraftTargetWeeks(Object.fromEntries(mappingPlans.map((plan) => [plan.id, plan.target_week])));
    setTimelineSaved(mappingPlans.length > 0);
  }, [mappingClass, mappingSubject, term?.id, mappingPlans]);
  useEffect(() => {
    if (!schoolId || !term?.id || !mappingClass || !mappingSubject) return;
    let cancelled = false;
    const loadSelectedPlans = async () => {
      const { data, error } = await supabaseUntyped.from('curriculum_tracker_plans')
        .select('id,class_id,subject_id,term_id,target_week,curriculum_sub_strand_id,curriculum_sub_strands(id,sub_strand_name,curriculum_strands(strand_name))')
        .eq('school_id', schoolId).eq('class_id', mappingClass).eq('subject_id', mappingSubject).eq('term_id', term.id);
      if (!cancelled && !error && data?.length) {
        setPlans((current) => [...current.filter((plan) => !(plan.class_id === mappingClass && plan.subject_id === mappingSubject && plan.term_id === term.id)), ...(data as Plan[])]);
      }
    };
    void loadSelectedPlans();
    return () => { cancelled = true; };
  }, [schoolId, term?.id, mappingClass, mappingSubject]);
  const filteredSummaries = teacherSummaries.filter((item) => {
    const haystack = `${item.assignment.teachers?.first_name || ''} ${item.assignment.teachers?.last_name || ''} ${item.assignment.subjects?.name || ''} ${formatClassStream(item.assignment.classes)}`.toLowerCase();
    return haystack.includes(search.toLowerCase()) && (!showOnlyOverdue || item.overdue.length > 0);
  });
  const wasRecentlyAlerted = (teacherId: string) => recentAlerts.some((item) => item.teacher_id === teacherId && item.term_id === term?.id && Date.now() - new Date(item.sent_at).getTime() < 86400000);

  const createMapping = async () => {
    if (!user?.schoolId || !term || !mappingClass || !mappingSubject) return;
    setSavingMapping(true);
    try {
      const cls = classes.find((item) => item.id === mappingClass); const subject = subjects.find((item) => item.id === mappingSubject); const grade = resolveGradeNumber(cls); const appSubjectName = String(subject?.name || '').trim().toLowerCase(); const curriculumSubjectName = appSubjectName === 'cre' ? 'Christian Religious Education' : appSubjectName === 'agriculture' ? (grade >= 7 ? 'Agriculture and Nutrition' : 'Agriculture & Nutrition') : appSubjectName === 'creative arts' && grade >= 7 ? 'Creative Arts and Sports' : appSubjectName === 'english' && grade === 6 ? 'English Activities' : appSubjectName === 'kiswahili' && grade === 6 ? 'Kiswahili Activities' : appSubjectName === 'integrated science' && grade === 6 ? 'Science & Technology' : subject?.name;
      if (!grade) throw new Error(`Could not determine the grade for ${formatClassStream(cls)}. Check the class grade or level before mapping.`);
      const { data: gradeRow } = await supabaseUntyped.from('curriculum_grades').select('id').eq('grade_number', grade).maybeSingle();
      const canonicalSubject = (value: string) => String(value || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '').replace(/activities$/g, '');
      const requestedSubject = canonicalSubject(curriculumSubjectName || subject?.name || '');
      const { data: curriculumSubjects } = await supabaseUntyped.from('curriculum_subjects').select('id,subject_name').eq('grade_id', gradeRow?.id || '');
      const curriculumSubject = (curriculumSubjects || []).find((candidate: any) => canonicalSubject(candidate.subject_name) === requestedSubject)
        || (curriculumSubjects || []).find((candidate: any) => {
          const candidateName = canonicalSubject(candidate.subject_name);
          return requestedSubject === 'agriculture' ? candidateName.includes('agriculture') : requestedSubject && (candidateName.includes(requestedSubject) || requestedSubject.includes(candidateName));
        });
      if (!curriculumSubject?.id) throw new Error(`No matching KICD curriculum hierarchy was found for ${subject?.name || 'this learning area'} in Grade ${grade}.`);
      const { data: strands } = await supabaseUntyped.from('curriculum_strands').select('id,strand_order,curriculum_sub_strands(id,sub_strand_order,is_current)').eq('subject_id', curriculumSubject.id).eq('is_current', true).order('strand_order');
      const subStrands = (strands || []).flatMap((strand: any) => (strand.curriculum_sub_strands || []).filter((item: any) => item.is_current !== false).sort((a: any, b: any) => (a.sub_strand_order || 0) - (b.sub_strand_order || 0)).map((item: any) => item.id));
      if (!subStrands.length) throw new Error('No current sub-strands found for this learning area.');
      const termWeekCount = Math.max(1, weeksInTerm({ startDate: term.start_date, endDate: term.end_date }));
      const firstWeek = Math.min(Math.max(1, mappingStartWeek), termWeekCount);
      const availableWeeks = Array.from({ length: termWeekCount - firstWeek + 1 }, (_, index) => firstWeek + index);
      const rows = subStrands.map((id: string, index: number) => ({ school_id: user.schoolId, class_id: mappingClass, subject_id: mappingSubject, curriculum_sub_strand_id: id, term_id: term.id, term: term.name, target_week: availableWeeks[Math.min(availableWeeks.length - 1, Math.floor((index / subStrands.length) * availableWeeks.length))], lessons_allocated: null, source_url: 'https://kicd.ac.ke/cbc-materials/curriculum-designs/regular-curriculum-designs/', notes: `Baseline distribution across ${availableWeeks.length} school weeks; adjust individual target weeks for holidays, exams, lesson frequency, or pacing.`, is_manual: true, created_by: user.id }));
      const { error } = await supabaseUntyped.from('curriculum_tracker_plans').upsert(rows, { onConflict: 'school_id,class_id,subject_id,curriculum_sub_strand_id,term_id' });
      if (error) throw error;
      toast.success(`${rows.length} sub-strands mapped to ${term.name}`); await load(true);
    } catch (error: any) { toast.error(error.message || 'Could not create mapping'); } finally { setSavingMapping(false); }
  };

  const saveTimeline = async () => {
    if (!user?.schoolId || !mappingPlans.length) return;
    const changed = mappingPlans.filter((plan) => Number(draftTargetWeeks[plan.id]) !== plan.target_week);
    if (!changed.length) { setTimelineSaved(true); toast.info('No timeline changes to save.'); return; }
    setTimelineSaving(true); setTimelineSaved(false);
    try {
      const maxWeek = Math.max(1, weeksInTerm({ startDate: term?.start_date || '', endDate: term?.end_date || '' }));
      const results = await Promise.all(changed.map((plan) => supabaseUntyped.from('curriculum_tracker_plans').update({ target_week: Math.max(1, Math.min(maxWeek, Math.round(Number(draftTargetWeeks[plan.id]) || plan.target_week))), is_manual: true }).eq('id', plan.id).eq('school_id', user.schoolId)));
      const failure = results.find((result) => result.error)?.error;
      if (failure) throw failure;
      const savedWeeks = Object.fromEntries(changed.map((plan) => [plan.id, Math.max(1, Math.min(maxWeek, Math.round(Number(draftTargetWeeks[plan.id]) || plan.target_week)))]));
      setDraftTargetWeeks((current) => ({ ...current, ...savedWeeks }));
      setPlans((current) => current.map((plan) => savedWeeks[plan.id] ? { ...plan, target_week: savedWeeks[plan.id] } : plan));
      setTimelineSaved(true); toast.success('Timeline changes saved');
    } catch (error: any) { toast.error(error.message || 'Could not save timeline changes'); } finally { setTimelineSaving(false); }
  };

  const sendWarning = async (summary: Summary) => {
    if (!user?.schoolId || !term) return;
    if (wasRecentlyAlerted(summary.assignment.teacher_id)) { toast.info('A warning was already sent to this teacher in the last 24 hours.'); return; }
    const teacher = summary.assignment.teachers; setSending(summary.assignment.teacher_id);
    const message = `You have ${summary.overdue.length} overdue curriculum topic${summary.overdue.length === 1 ? '' : 's'} in ${summary.assignment.subjects?.name || 'your subject'} for ${formatClassStream(summary.assignment.classes)}. Please update your tracker.`;
    const { error: notificationError } = await supabaseUntyped.from('notifications').insert({ user_id: teacher?.profile_id, school_id: user.schoolId, title: 'Curriculum coverage reminder', message, type: 'warning', action_url: '/teacher/curriculum-tracker' });
    const { error: alertError } = await supabaseUntyped.from('curriculum_warning_alerts').insert({ school_id: user.schoolId, teacher_id: summary.assignment.teacher_id, term_id: term.id, overdue_count: summary.overdue.length, weeks_behind: summary.weeksBehind, channel: 'in_app', sent_by: user.id });
    setSending(null);
    if (notificationError || alertError) toast.error(notificationError?.message || alertError?.message || 'Could not send warning'); else { setRecentAlerts((current) => [{ teacher_id: summary.assignment.teacher_id, term_id: term.id, sent_at: new Date().toISOString() }, ...current]); toast.success(`Warning sent to ${teacher?.first_name || 'teacher'}`); }
  };

  const downloadReport = () => {
    if (!term) return;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFillColor(15, 42, 67); doc.rect(0, 0, 297, 34, 'F'); doc.setTextColor(255, 255, 255); doc.setFontSize(19); doc.text('Zamifu Analytics', 15, 14); doc.setFontSize(12); doc.text('Curriculum Coverage Report', 15, 23); doc.setFontSize(9); doc.text(`${term.name} · ${term.academic_year} · Week ${currentWeek}`, 282, 19, { align: 'right' });
    doc.setTextColor(30, 41, 59); doc.setFontSize(10); doc.text(`Generated ${new Date().toLocaleDateString()} · School monitoring summary`, 15, 43);
    autoTable(doc, { startY: 49, theme: 'plain', styles: { fontSize: 10, cellPadding: 4 }, headStyles: { fillColor: [226, 232, 240], textColor: [30, 41, 59], fontStyle: 'bold' }, head: [['Mapped topics', 'Recorded as taught', 'School coverage', 'Overdue topics', 'Teachers needing attention']], body: [[String(expected), String(taught), `${percent(taught, expected)}%`, String(overdueTotal), String(teacherSummaries.filter((item) => item.overdue.length).length)]] });
    autoTable(doc, { startY: 78, theme: 'striped', styles: { fontSize: 8.5, cellPadding: 3 }, headStyles: { fillColor: [37, 99, 235] }, head: [['Teacher', 'Learning area / class', 'Mapped', 'Taught', 'Pending', 'Overdue', 'Coverage', 'Weeks behind']], body: teacherSummaries.map((item) => { const teacher = `${item.assignment.teachers?.first_name || ''} ${item.assignment.teachers?.last_name || ''}`.trim() || 'Unassigned'; return [teacher, `${item.assignment.subjects?.name || ''} / ${formatClassStream(item.assignment.classes)}`, String(item.expected), String(item.taught), String(item.pending), String(item.overdue.length), `${percent(item.taught, item.expected)}%`, String(item.weeksBehind)]; }) });
    const finalY = (doc as any).lastAutoTable?.finalY || 115; doc.setFontSize(11); doc.setTextColor(15, 42, 67); doc.text('Overdue topic detail', 15, finalY + 12);
    autoTable(doc, { startY: finalY + 16, theme: 'grid', styles: { fontSize: 8, cellPadding: 2.5 }, headStyles: { fillColor: [220, 38, 38] }, head: [['Teacher', 'Learning area', 'Class', 'Strand / sub-strand', 'Target week', 'Weeks behind']], body: teacherSummaries.flatMap((item) => item.overdue.map((plan) => [`${item.assignment.teachers?.first_name || ''} ${item.assignment.teachers?.last_name || ''}`.trim(), item.assignment.subjects?.name || '', formatClassStream(item.assignment.classes), `${plan.curriculum_sub_strands?.curriculum_strands?.strand_name || ''} / ${plan.curriculum_sub_strands?.sub_strand_name || ''}`, `Week ${plan.target_week}`, String(overdueWeeks(plan.target_week, currentWeek))])) });
    doc.save(`zamifu_curriculum_report_${term.name.replace(/\s+/g, '_')}_${term.academic_year}.pdf`);
    toast.success('Curriculum report downloaded');
  };

  if (loading) return <div className="flex min-h-[420px] items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-blue-600" /></div>;
  return <div className="mx-auto min-w-0 w-full max-w-7xl space-y-6 pb-10">
    <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#111827] via-[#1e3a5f] to-[#2563eb] p-5 text-white shadow-xl sm:p-6 md:p-8"><div className="absolute -right-20 -top-24 h-72 w-72 rounded-full bg-cyan-300/20 blur-3xl" /><div className="relative flex min-w-0 flex-col justify-between gap-6 lg:flex-row lg:items-end"><div><p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-blue-200">School admin portal · academic oversight</p><h1 className="text-3xl font-bold tracking-tight md:text-4xl">Curriculum Tracker</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-blue-50">See syllabus coverage across every assigned learning area, intervene early, and keep your school on pace.</p></div><div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap lg:w-auto"><select value={term?.id || ''} onChange={(event) => setTerm(terms.find((item) => item.id === event.target.value) || null)} className="w-full rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 text-sm font-semibold text-white outline-none sm:w-auto"><option className="text-slate-900" value="">Select term</option>{terms.map((item) => <option className="text-slate-900" key={item.id} value={item.id}>{item.name} · {item.academic_year}</option>)}</select><button onClick={() => load(true)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold backdrop-blur hover:bg-white/20 sm:w-auto"><RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh</button><button onClick={downloadReport} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-blue-800 shadow-sm hover:bg-blue-50 sm:w-auto"><Download className="h-4 w-4" /> PDF report</button></div></div></section>
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-sm font-semibold text-slate-500">Mapped topics</p><p className="mt-2 text-3xl font-bold text-slate-900">{expected}</p><p className="mt-1 text-xs text-slate-500">Across active assignments</p></div><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-sm font-semibold text-slate-500">School coverage</p><p className="mt-2 text-3xl font-bold text-blue-700">{percent(taught, expected)}%</p><div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${percent(taught, expected)}%` }} /></div></div><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-sm font-semibold text-slate-500">Taught topics</p><p className="mt-2 text-3xl font-bold text-emerald-700">{taught}</p><p className="mt-1 text-xs text-slate-500">Recorded by teachers</p></div><div className={`rounded-2xl border p-5 shadow-sm ${overdueTotal ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-white'}`}><p className={`text-sm font-semibold ${overdueTotal ? 'text-red-700' : 'text-slate-500'}`}>Overdue topics</p><p className={`mt-2 text-3xl font-bold ${overdueTotal ? 'text-red-700' : 'text-slate-900'}`}>{overdueTotal}</p><p className={`mt-1 text-xs ${overdueTotal ? 'text-red-600' : 'text-slate-500'}`}>{overdueTotal ? 'Requires intervention' : 'School is on track'}</p></div></section>
    <section className="grid gap-5 lg:grid-cols-[1.5fr_1fr]"><div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center"><div><h2 className="text-xl font-bold text-slate-900">Teacher monitoring</h2><p className="mt-1 text-sm text-slate-500">Assignments with overdue topics need attention first.</p></div><div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:flex-row sm:items-center"><label className="relative w-full sm:w-auto"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search teacher or class" className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-xs outline-none focus:border-blue-500 sm:w-48" /></label><button onClick={() => setShowOnlyOverdue((value) => !value)} className={`inline-flex w-full items-center justify-center gap-1 rounded-xl px-3 py-2 text-xs font-bold sm:w-auto ${showOnlyOverdue ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-600'}`}><Filter className="h-3.5 w-3.5" /> {showOnlyOverdue ? 'Overdue' : 'All'}</button></div></div><div className="mt-5 overflow-x-auto"><table className="w-full min-w-[680px] text-sm"><thead><tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wider text-slate-400"><th className="pb-3">Teacher</th><th className="pb-3">Assignment</th><th className="pb-3">Progress</th><th className="pb-3">Overdue</th><th className="pb-3 text-right">Action</th></tr></thead><tbody>{filteredSummaries.map((item) => { const teacher = item.assignment.teachers; const duplicate = wasRecentlyAlerted(item.assignment.teacher_id); return <tr key={item.assignment.id} className="border-b border-slate-50 last:border-0"><td className="py-4"><div className="flex items-center gap-3"><div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700">{initials(teacher)}</div><div><p className="font-bold text-slate-900">{teacher?.first_name} {teacher?.last_name}</p><p className="text-xs text-slate-500">{item.expected} mapped topics</p></div></div></td><td><p className="font-medium text-slate-700">{item.assignment.subjects?.name}</p><p className="text-xs text-slate-500">{formatClassStream(item.assignment.classes)}</p></td><td><p className="font-bold text-slate-800">{percent(item.taught, item.expected)}%</p><div className="mt-1 h-1.5 w-20 rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${percent(item.taught, item.expected)}%` }} /></div></td><td><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${item.overdue.length ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>{item.overdue.length || 'On track'}</span></td><td className="text-right"><button onClick={() => setSelectedTeacher(item)} className="mr-2 inline-flex items-center gap-1 text-xs font-bold text-blue-700">View <ChevronRight className="h-3.5 w-3.5" /></button>{item.overdue.length > 0 && <button onClick={() => sendWarning(item)} disabled={duplicate || sending === item.assignment.teacher_id} title={duplicate ? 'Warning already sent in the last 24 hours' : 'Send in-app warning'} className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"><Bell className="h-3 w-3" /> {sending === item.assignment.teacher_id ? 'Sending' : duplicate ? 'Sent today' : 'Warn'}</button>}</td></tr>; })}</tbody></table>{filteredSummaries.length === 0 && <div className="py-12 text-center"><ShieldCheck className="mx-auto h-9 w-9 text-emerald-500" /><p className="mt-3 font-bold text-slate-800">Everyone is on track</p><p className="mt-1 text-sm text-slate-500">No teachers match the current filter.</p></div>}</div></div><div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center"><div><h2 className="text-xl font-bold text-slate-900">Term pulse</h2><p className="mt-1 text-sm text-slate-500">Week {currentWeek} · {term?.name || 'No term'}</p></div><div className="relative h-28 w-28 shrink-0"><svg className="h-28 w-28 -rotate-90"><circle cx="56" cy="56" r="45" fill="none" stroke="#e2e8f0" strokeWidth="10" /><circle cx="56" cy="56" r="45" fill="none" stroke="#2563eb" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${percent(taught, expected) * 2.827} 283`} /></svg><span className="absolute inset-0 flex items-center justify-center text-xl font-bold text-slate-900">{percent(taught, expected)}%</span></div></div><div className="mt-5 space-y-3"><div className="flex justify-between text-sm"><span className="text-slate-500">Taught</span><span className="font-bold text-emerald-700">{taught}</span></div><div className="flex justify-between text-sm"><span className="text-slate-500">Pending</span><span className="font-bold text-amber-700">{Math.max(0, expected - taught - overdueTotal)}</span></div><div className="flex justify-between text-sm"><span className="text-slate-500">Overdue</span><span className="font-bold text-red-700">{overdueTotal}</span></div></div><div className="mt-5 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-600">Target weeks are calculated from the selected school term dates. A topic becomes overdue only after its target week has passed and no teaching date is recorded.</div></div></section>
    <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div className="flex items-start gap-3"><div className="rounded-xl bg-blue-100 p-2 text-blue-700"><Plus className="h-5 w-5" /></div><div className="min-w-0"><h2 className="text-xl font-bold text-slate-900">Map a curriculum timeline</h2><p className="mt-1 text-sm text-slate-500">Creates every current strand and sub-strand from the KICD hierarchy, then distributes it across the selected term weeks. Adjust any target below for your school calendar.</p></div></div><div className="mt-5 grid gap-3 md:grid-cols-[1fr_1fr_180px_auto]"><select value={mappingClass} onChange={(event) => setMappingClass(event.target.value)} className="min-w-0 rounded-xl border border-slate-200 px-3 py-3 text-sm"><option value="">Choose class</option>{classes.map((item) => <option key={item.id} value={item.id}>{formatClassStream(item)}</option>)}</select><select value={mappingSubject} onChange={(event) => setMappingSubject(event.target.value)} className="min-w-0 rounded-xl border border-slate-200 px-3 py-3 text-sm"><option value="">Choose learning area</option>{subjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><input type="number" min="1" max="20" value={mappingStartWeek} onChange={(event) => setMappingStartWeek(Number(event.target.value))} className="min-w-0 rounded-xl border border-slate-200 px-3 py-3 text-sm" placeholder="Starting week" /><button onClick={createMapping} disabled={savingMapping || !mappingClass || !mappingSubject} className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50">{savingMapping ? 'Mapping…' : 'Create timeline'}</button></div>{mappingPlans.length > 0 && <div className="mt-6 min-w-0 overflow-hidden rounded-xl border border-slate-100"><div className="flex flex-col gap-3 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="text-sm font-bold text-slate-800">Edit mapped target weeks</p><p className="truncate text-xs text-slate-500">{mappingPlans.length} sub-strands · {formatClassStream(classes.find((item) => item.id === mappingClass))} · {subjects.find((item) => item.id === mappingSubject)?.name}</p></div><div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end"><span className={`text-xs font-semibold ${timelineSaved ? 'text-emerald-600' : 'text-amber-600'}`}>{timelineSaved ? 'Saved ✓' : 'Unsaved changes'}</span><button onClick={() => void saveTimeline()} disabled={timelineSaving} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50">{timelineSaving ? 'Saving…' : 'Save Changes'}</button></div></div><div className="max-h-72 min-w-0 divide-y divide-slate-100 overflow-y-auto">{mappingPlans.map((plan) => <div key={plan.id} className="flex min-w-0 flex-col items-stretch gap-3 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4"><div className="min-w-0"><p className="break-words text-sm font-semibold leading-5 text-slate-800">{plan.curriculum_sub_strands?.curriculum_strands?.strand_name} <span className="font-normal text-slate-400">/</span> {plan.curriculum_sub_strands?.sub_strand_name}</p><p className="text-xs text-slate-500">Current curriculum hierarchy · target is school-specific</p></div><label className="flex w-full shrink-0 items-center justify-between gap-3 text-xs font-bold text-slate-500 sm:w-auto sm:justify-end">Target week<select value={draftTargetWeeks[plan.id] ?? plan.target_week} disabled={timelineSaving} onChange={(event) => { setDraftTargetWeeks((current) => ({ ...current, [plan.id]: Number(event.target.value) })); setTimelineSaved(false); }} className="min-w-[7rem] w-28 shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-2 text-center text-sm font-bold text-slate-800">{Array.from({ length: Math.max(1, weeksInTerm(term ? { startDate: term.start_date, endDate: term.end_date } : { startDate: '' })) }, (_, index) => index + 1).map((week) => <option key={week} value={week}>Week {week}</option>)}</select></label></div>)}</div></div>}</section>
    {selectedTeacher && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" onClick={() => setSelectedTeacher(null)}><div className="max-h-[88vh] w-full max-w-3xl overflow-auto rounded-3xl bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}><div className="flex items-start justify-between border-b border-slate-100 p-4 sm:p-6"><div><p className="text-xs font-bold uppercase tracking-wider text-blue-600">Teacher drill-down</p><h2 className="mt-1 text-2xl font-bold text-slate-900">{selectedTeacher.assignment.teachers?.first_name} {selectedTeacher.assignment.teachers?.last_name}</h2><p className="mt-1 text-sm text-slate-500">{selectedTeacher.assignment.subjects?.name} · {formatClassStream(selectedTeacher.assignment.classes)} · {term?.name}</p></div><button onClick={() => setSelectedTeacher(null)} className="rounded-xl p-2 hover:bg-slate-100"><X className="h-5 w-5" /></button></div><div className="grid gap-3 p-4 sm:grid-cols-3 sm:p-6"><div className="rounded-xl bg-emerald-50 p-4"><p className="text-xs font-bold uppercase text-emerald-700">Taught</p><p className="mt-1 text-2xl font-bold text-emerald-800">{selectedTeacher.taught}</p></div><div className="rounded-xl bg-amber-50 p-4"><p className="text-xs font-bold uppercase text-amber-700">Pending</p><p className="mt-1 text-2xl font-bold text-amber-800">{selectedTeacher.pending - selectedTeacher.overdue.length}</p></div><div className="rounded-xl bg-red-50 p-4"><p className="text-xs font-bold uppercase text-red-700">Overdue</p><p className="mt-1 text-2xl font-bold text-red-800">{selectedTeacher.overdue.length}</p></div></div><div className="px-6 pb-6"><h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-500">Topic-by-topic status</h3><div className="space-y-2">{termPlans.filter((plan) => plan.class_id === selectedTeacher.assignment.class_id && plan.subject_id === selectedTeacher.assignment.subject_id).map((plan) => { const item = coverageByKey.get(`${plan.id}:${selectedTeacher.assignment.teacher_id}`); const state = coverageState(plan.target_week, item?.date_taught, currentWeek); return <div key={plan.id} className={`flex items-center justify-between gap-4 rounded-xl border p-3 ${state === 'overdue' ? 'border-red-200 bg-red-50' : 'border-slate-100 bg-slate-50'}`}><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-800">{plan.curriculum_sub_strands?.curriculum_strands?.strand_name} <span className="font-normal text-slate-400">/</span> {plan.curriculum_sub_strands?.sub_strand_name}</p><p className="mt-1 text-xs text-slate-500">Target week {plan.target_week}{item?.date_taught ? ` · taught ${formatDate(item.date_taught)}` : ''}</p></div><span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${state === 'taught' ? 'bg-emerald-100 text-emerald-700' : state === 'overdue' ? 'bg-red-100 text-red-700' : 'bg-slate-200 text-slate-600'}`}>{state === 'taught' ? 'Taught' : state === 'overdue' ? `Overdue · ${overdueWeeks(plan.target_week, currentWeek)}w` : 'Pending'}</span></div>; })}</div></div></div></div>}
  </div>;
}
