/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect, react-hooks/preserve-manual-memoization */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, Download, Loader2, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useAuth } from '@/contexts/AuthContext';
import { supabaseUntyped } from '@/lib/supabase/client';
import { formatClassStream } from '@/lib/class-label';
import { coverageState, percent, weekFromTerm } from '@/lib/curriculum-tracker';

type Term = { id: string; name: string; start_date: string; end_date: string; academic_year: string; is_current: boolean };
type Plan = { id: string; class_id: string; subject_id: string; term_id: string; target_week: number; curriculum_sub_strand_id: string; curriculum_sub_strands?: any };
type Assignment = { id: string; teacher_id: string; class_id: string; subject_id: string; teachers?: any; classes?: any; subjects?: any };
type Coverage = { plan_id: string; teacher_id: string; date_taught: string | null };

export default function SchoolAdminCurriculumTracker() {
  const { user } = useAuth();
  const [term, setTerm] = useState<Term | null>(null);
  const [terms, setTerms] = useState<Term[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [coverage, setCoverage] = useState<Coverage[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [selectedTeacher, setSelectedTeacher] = useState<any>(null);
  const [mappingClass, setMappingClass] = useState('');
  const [mappingSubject, setMappingSubject] = useState('');
  const [mappingStartWeek, setMappingStartWeek] = useState(1);
  const [loading, setLoading] = useState(true);
  const [savingMapping, setSavingMapping] = useState(false);
  const [sending, setSending] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user?.schoolId) return;
    setLoading(true);
    const [{ data: termRows }, { data: planRows }, { data: coverageRows }, { data: assignmentRows }, { data: classRows }, { data: subjectRows }] = await Promise.all([
      supabaseUntyped.from('terms').select('id,name,start_date,end_date,academic_year,is_current').eq('school_id', user.schoolId).order('start_date', { ascending: false }),
      supabaseUntyped.from('curriculum_tracker_plans').select('id,class_id,subject_id,term_id,target_week,curriculum_sub_strand_id,curriculum_sub_strands(id,sub_strand_name,curriculum_strands(strand_name))').eq('school_id', user.schoolId),
      supabaseUntyped.from('curriculum_coverage').select('plan_id,teacher_id,date_taught').eq('school_id', user.schoolId),
      supabaseUntyped.from('teacher_subject_assignments').select('id,teacher_id,class_id,subject_id,teachers(id,first_name,last_name,profile_id),classes(id,name,stream,stream_name),subjects(id,name)').eq('school_id', user.schoolId).eq('is_active', true),
      supabaseUntyped.from('classes').select('id,name,stream,stream_name,level,grade_level').eq('school_id', user.schoolId).eq('is_active', true).order('name'),
      supabaseUntyped.from('subjects').select('id,name').eq('school_id', user.schoolId).order('name'),
    ]);
    const current = ((termRows || []) as Term[]).find((item) => item.is_current) || (termRows || [])[0] || null;
    setTerms((termRows || []) as Term[]); setTerm(current); setPlans((planRows || []) as Plan[]); setCoverage((coverageRows || []) as Coverage[]); setAssignments((assignmentRows || []) as Assignment[]); setClasses(classRows || []); setSubjects(subjectRows || []); setLoading(false);
  }, [user?.schoolId]);
  useEffect(() => { load(); }, [load]);

  const currentWeek = term ? weekFromTerm(term.start_date) : 1;
  const coverageByKey = useMemo(() => new Map(coverage.map((item) => [`${item.plan_id}:${item.teacher_id}`, item])), [coverage]);
  const termPlans = plans.filter((plan) => term?.id === plan.term_id);
  const expected = termPlans.length;
  const taught = termPlans.reduce((count, plan) => count + (coverage.some((item) => item.plan_id === plan.id && item.date_taught) ? 1 : 0), 0);
  const overdueTotal = termPlans.filter((plan) => coverageState(plan.target_week, coverage.find((item) => item.plan_id === plan.id)?.date_taught, currentWeek) === 'overdue').length;
  const teacherSummaries = useMemo(() => assignments.map((assignment) => {
    const ownPlans = termPlans.filter((plan) => plan.class_id === assignment.class_id && plan.subject_id === assignment.subject_id);
    const ownCoverage = ownPlans.map((plan) => coverageByKey.get(`${plan.id}:${assignment.teacher_id}`));
    const overdue = ownPlans.filter((plan, index) => coverageState(plan.target_week, ownCoverage[index]?.date_taught, currentWeek) === 'overdue');
    const maxBehind = overdue.length ? Math.max(...overdue.map((item) => currentWeek - item.target_week)) : 0;
    return { assignment, expected: ownPlans.length, taught: ownCoverage.filter((item) => item?.date_taught).length, overdue, weeksBehind: maxBehind };
  }).filter((item) => item.overdue.length > 0), [assignments, termPlans, coverageByKey, currentWeek]);

  const createMapping = async () => {
    if (!user?.schoolId || !term || !mappingClass || !mappingSubject) return;
    setSavingMapping(true);
    const cls = classes.find((item) => item.id === mappingClass);
    const subject = subjects.find((item) => item.id === mappingSubject);
    const grade = Number(cls?.grade_level || cls?.level || 0);
    const { data: curriculumSubject } = await supabaseUntyped.from('curriculum_subjects').select('id').eq('subject_name', subject?.name).eq('grade_id', (await supabaseUntyped.from('curriculum_grades').select('id').eq('grade_number', grade).maybeSingle()).data?.id || '').maybeSingle();
    if (!curriculumSubject?.id) { toast.error('No matching KICD curriculum hierarchy was found for this grade and subject.'); setSavingMapping(false); return; }
    const { data: strands } = await supabaseUntyped.from('curriculum_strands').select('id,curriculum_sub_strands(id)').eq('subject_id', curriculumSubject.id).eq('is_current', true).order('strand_order');
    const subStrands = (strands || []).flatMap((strand: any) => (strand.curriculum_sub_strands || []).map((item: any) => item.id));
    if (!subStrands.length) { toast.error('No current sub-strands found.'); setSavingMapping(false); return; }
    const rows = subStrands.map((subStrandId: string, index: number) => ({ school_id: user.schoolId, class_id: mappingClass, subject_id: mappingSubject, curriculum_sub_strand_id: subStrandId, term_id: term.id, term: term.name, target_week: mappingStartWeek + index, lessons_allocated: null, is_manual: true, created_by: user.id }));
    const { error } = await supabaseUntyped.from('curriculum_tracker_plans').upsert(rows, { onConflict: 'school_id,class_id,subject_id,curriculum_sub_strand_id,term_id' });
    setSavingMapping(false);
    if (error) toast.error(error.message); else { toast.success(`${rows.length} sub-strands mapped`); await load(); }
  };

  const sendWarning = async (summary: any) => {
    if (!user?.schoolId || !term) return;
    setSending(summary.assignment.teacher_id);
    const teacher = summary.assignment.teachers;
    const message = `You have ${summary.overdue.length} overdue curriculum topic${summary.overdue.length === 1 ? '' : 's'} in ${summary.assignment.subjects?.name || 'your subject'} for ${formatClassStream(summary.assignment.classes)}. Please update your tracker.`;
    const { error: notificationError } = await supabaseUntyped.from('notifications').insert({ user_id: teacher?.profile_id, school_id: user.schoolId, title: 'Curriculum coverage reminder', message, type: 'warning', action_url: '/teacher/curriculum-tracker' });
    await supabaseUntyped.from('curriculum_warning_alerts').insert({ school_id: user.schoolId, teacher_id: summary.assignment.teacher_id, term_id: term.id, overdue_count: summary.overdue.length, weeks_behind: summary.weeksBehind, channel: 'in_app', sent_by: user.id });
    setSending(null);
    if (notificationError) toast.error(notificationError.message); else toast.success(`Warning sent to ${teacher?.first_name || 'teacher'}`);
  };

  const downloadReport = () => {
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.setFontSize(16); doc.text('Zamifu Analytics — Curriculum Coverage Report', 148, 14, { align: 'center' });
    doc.setFontSize(10); doc.text(`${term?.name || 'Current term'} · Week ${currentWeek}`, 148, 21, { align: 'center' });
    autoTable(doc, { startY: 30, head: [['Metric', 'Value']], body: [['Expected sub-strands', String(expected)], ['Taught sub-strands', String(taught)], ['School coverage', `${percent(taught, expected)}%`], ['Overdue topics', String(overdueTotal)]] });
    autoTable(doc, { startY: 75, head: [['Teacher', 'Subject / Class', 'Expected', 'Taught', 'Overdue', 'Weeks behind']], body: teacherSummaries.map((item) => [`${item.assignment.teachers?.first_name || ''} ${item.assignment.teachers?.last_name || ''}`.trim(), `${item.assignment.subjects?.name || ''} / ${formatClassStream(item.assignment.classes)}`, String(item.expected), String(item.taught), String(item.overdue.length), String(item.weeksBehind)]) });
    doc.save(`curriculum_coverage_${term?.name?.replace(/\s+/g, '_') || 'term'}.pdf`);
  };

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-blue-600" /></div>;
  return <div className="space-y-6 max-w-7xl mx-auto"><div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4"><div><p className="text-sm text-blue-600 font-semibold">School Admin Portal</p><h1 className="text-3xl font-bold text-gray-900">Curriculum Tracker</h1><p className="text-gray-600 mt-1">Monitor syllabus coverage and support teachers before gaps grow.</p></div><div className="flex gap-2"><select value={term?.id || ''} onChange={(event) => setTerm(terms.find((item) => item.id === event.target.value) || null)} className="rounded-xl border px-3 py-2 text-sm">{terms.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.academic_year}</option>)}</select><button onClick={downloadReport} className="inline-flex items-center gap-2 rounded-xl bg-gray-900 px-4 py-2 text-sm font-semibold text-white"><Download className="w-4 h-4" /> Download Curriculum Report</button></div></div>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">{[['Expected sub-strands', expected, 'text-blue-700'], ['Taught sub-strands', taught, 'text-emerald-700'], ['School coverage', `${percent(taught, expected)}%`, 'text-indigo-700'], ['Overdue count', overdueTotal, 'text-red-700']].map(([label, value, tone]) => <div key={String(label)} className="rounded-2xl bg-white border p-5"><p className="text-sm text-gray-500">{label}</p><p className={`text-3xl font-bold mt-2 ${tone}`}>{value}</p></div>)}</div>
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5"><div className="lg:col-span-2 rounded-2xl bg-white border p-5"><div className="flex items-center justify-between mb-4"><div><h2 className="text-lg font-bold">Teachers behind schedule</h2><p className="text-sm text-gray-500">Only assignments with overdue target weeks appear here.</p></div><AlertTriangle className="w-5 h-5 text-amber-500" /></div>{teacherSummaries.length === 0 ? <div className="py-10 text-center text-emerald-700"><CheckCircle2 className="w-8 h-8 mx-auto mb-2" />Everyone is on track.</div> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-gray-500 border-b"><th className="py-3">Teacher</th><th>Subject / Class</th><th>Overdue</th><th>Weeks behind</th><th /></tr></thead><tbody>{teacherSummaries.map((item) => <tr key={item.assignment.id} className="border-b last:border-0"><td className="py-4 font-semibold">{item.assignment.teachers?.first_name} {item.assignment.teachers?.last_name}</td><td>{item.assignment.subjects?.name} · {formatClassStream(item.assignment.classes)}</td><td className="font-bold text-red-600">{item.overdue.length}</td><td>{item.weeksBehind}</td><td className="text-right whitespace-nowrap"><button onClick={() => setSelectedTeacher(item)} className="mr-2 text-blue-700 font-semibold">View</button><button onClick={() => sendWarning(item)} disabled={sending === item.assignment.teacher_id} className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2 py-1 text-xs font-bold text-white"><Bell className="w-3 h-3" /> {sending === item.assignment.teacher_id ? 'Sending…' : 'Send warning'}</button></td></tr>)}</tbody></table></div>}</div><div className="rounded-2xl bg-white border p-5"><h2 className="text-lg font-bold">Coverage overview</h2><div className="mt-6 flex items-center justify-center"><div className="relative w-40 h-40"><svg className="w-40 h-40 -rotate-90"><circle cx="80" cy="80" r="68" fill="none" stroke="#e5e7eb" strokeWidth="14" /><circle cx="80" cy="80" r="68" fill="none" stroke="#2563eb" strokeWidth="14" strokeLinecap="round" strokeDasharray={`${percent(taught, expected) * 4.27} 427`} /></svg><span className="absolute inset-0 flex items-center justify-center text-3xl font-bold">{percent(taught, expected)}%</span></div></div><p className="text-center text-sm text-gray-500 mt-4">Week {currentWeek} of {term?.name || 'term'}</p></div></div>
    <div className="rounded-2xl bg-white border p-5"><div className="flex items-center gap-2 mb-4"><Plus className="w-5 h-5 text-blue-600" /><div><h2 className="text-lg font-bold">Assign or backfill weekly mapping</h2><p className="text-sm text-gray-500">Creates a school-specific mapping from the current KICD hierarchy. Adjusting weeks per sub-strand can be done from the database later if needed.</p></div></div><div className="grid grid-cols-1 md:grid-cols-4 gap-3"><select value={mappingClass} onChange={(event) => setMappingClass(event.target.value)} className="rounded-xl border px-3 py-3 text-sm"><option value="">Choose class</option>{classes.map((item) => <option key={item.id} value={item.id}>{formatClassStream(item)}</option>)}</select><select value={mappingSubject} onChange={(event) => setMappingSubject(event.target.value)} className="rounded-xl border px-3 py-3 text-sm"><option value="">Choose subject</option>{subjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><input type="number" min="1" max="20" value={mappingStartWeek} onChange={(event) => setMappingStartWeek(Number(event.target.value))} className="rounded-xl border px-3 py-3 text-sm" placeholder="Start week" /><button onClick={createMapping} disabled={savingMapping || !mappingClass || !mappingSubject} className="rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{savingMapping ? 'Mapping…' : 'Create mapping'}</button></div></div>
    {selectedTeacher && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setSelectedTeacher(null)}><div className="bg-white rounded-2xl w-full max-w-2xl max-h-[80vh] overflow-auto p-6" onClick={(event) => event.stopPropagation()}><div className="flex justify-between items-start"><div><h2 className="text-xl font-bold">{selectedTeacher.assignment.teachers?.first_name} {selectedTeacher.assignment.teachers?.last_name}</h2><p className="text-sm text-gray-500">{selectedTeacher.assignment.subjects?.name} · {formatClassStream(selectedTeacher.assignment.classes)}</p></div><button onClick={() => setSelectedTeacher(null)}><X className="w-5 h-5" /></button></div><div className="mt-5 space-y-2">{termPlans.filter((plan) => plan.class_id === selectedTeacher.assignment.class_id && plan.subject_id === selectedTeacher.assignment.subject_id).map((plan) => { const item = coverageByKey.get(`${plan.id}:${selectedTeacher.assignment.teacher_id}`); const state = coverageState(plan.target_week, item?.date_taught, currentWeek); return <div key={plan.id} className={`rounded-xl border p-3 flex justify-between ${state === 'overdue' ? 'border-red-200 bg-red-50' : ''}`}><span className="text-sm">{plan.curriculum_sub_strands?.curriculum_strands?.strand_name} · {plan.curriculum_sub_strands?.sub_strand_name}</span><span className={`text-xs font-bold ${state === 'taught' ? 'text-emerald-700' : state === 'overdue' ? 'text-red-700' : 'text-gray-500'}`}>{state === 'taught' ? 'Taught' : state === 'overdue' ? 'Overdue' : 'Pending'}</span></div>; })}</div></div></div>}
  </div>;
}
