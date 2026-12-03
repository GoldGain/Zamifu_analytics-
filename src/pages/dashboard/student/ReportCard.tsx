import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabaseUntyped } from '@/lib/supabase/client';
import { Download, FileText, Loader2, Share2 } from 'lucide-react';
import PdfFontSizeDialog from '@/components/PdfFontSizeDialog';
import PhotoZoomModal from '@/components/PhotoZoomModal';
import { toast } from 'sonner';
import {
  generateUniqueAIComment,
  drawAchievements,
  drawNextTermStartDate,
  getPercentage,
  formatPosition,
  buildPerformanceTrend,
  renderSharedReportCard,
  type SchoolInfo,
  type SignatureInfo,
  type PerformanceTrendRecord,
} from '@/lib/reportCardPdf';
import {
  configurePdfFontSize,
  DEFAULT_PDF_FONT_SIZE,
  type PdfFontSize,
} from '@/lib/pdfFontSize';
import { calculateGradeForClass, gradePointsForClass, getSchoolLevelBand, is844Curriculum, rankingPointsMaxForClass } from '@/lib/grading';
import { gradeFromPoints } from '@/lib/pointsGrading';
import { computeBestPerSubject } from '@/lib/bestPerSubject';
import type { BestInSubject } from '@/lib/bestPerSubject';
import { formatClassStream } from '@/lib/class-label';
import { normalizeLearningAreaName } from '@/lib/learningAreas';
import { rankByPathway, rankByUnifiedRule } from '@/lib/ranking';
import { fetchAllRows } from '@/lib/paginatedQuery';
import { aggregateLearnerTotals, isExcludedResult, usesSevenSubjectRanking } from '@/lib/learnerTotals';
import { isSeniorCbeClass } from '@/lib/seniorPathways';
import { EMPTY_COMBINED_ASSESSMENT_DATA, fetchCombinedAssessmentData, type CombinedAssessmentData } from '@/lib/combined-assessment';

export default function StudentReportCard() {
  const { user } = useAuth();
  const [student, setStudent] = useState<any>(null);
  const [zoomPhoto, setZoomPhoto] = useState<string | null>(null);
  const [photoLoadError, setPhotoLoadError] = useState(false);
  const [results, setResults] = useState<any[]>([]);
  const [terms, setTerms] = useState<any[]>([]);
  const [selectedTerm, setSelectedTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [previousAvg, setPreviousAvg] = useState<number | null>(null);
  const [totalStudents, setTotalStudents] = useState(0);
  const [classPosition, setClassPosition] = useState<number | null>(null);
  const [schoolInfo, setSchoolInfo] = useState<SchoolInfo>({ name: '' });
  const [signatures, setSignatures] = useState<SignatureInfo>({});
  const [classBestList, setClassBestList] = useState<BestInSubject[]>([]);
  const [trendData, setTrendData] = useState<{ term: string; avg: number }[]>([]);
  const [combinedAssessmentData, setCombinedAssessmentData] = useState<CombinedAssessmentData>(EMPTY_COMBINED_ASSESSMENT_DATA);
  const [showFontSizeDialog, setShowFontSizeDialog] = useState(false);

  useEffect(() => { fetchData(); }, [user?.id]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const { data: studentData } = await supabaseUntyped
        .from('students')
        .select('*, classes!students_class_id_fkey(name, stream, stream_name, level, grade_level, curriculum, class_teacher_id)').or('is_active.eq.true,is_active.is.null')
        .eq('profile_id', user?.id)
        .eq('school_id', user?.schoolId)
        .single();
      setStudent(studentData);
      setPhotoLoadError(false);
      if (studentData) {
        const { count } = await supabaseUntyped
          .from('students')
          .select('id', { count: 'exact', head: true }).or('is_active.eq.true,is_active.is.null')
          .eq('class_id', studentData.class_id)
          .eq('school_id', studentData.school_id);
        setTotalStudents(count || 0);

        const { data: termsData } = await supabaseUntyped
          .from('terms')
          .select('*')
          .eq('school_id', studentData.school_id)
          .order('academic_year', { ascending: false });
        setTerms(termsData || []);
        if (termsData && termsData.length > 0) {
          setSelectedTerm(termsData[0].id);
        }

        await fetchSchoolInfo(studentData.school_id);
        await fetchSignatures(studentData.school_id, studentData.classes?.class_teacher_id);
      }
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };

  const fetchSchoolInfo = async (schoolId: string) => {
    try {
      const { data } = await supabaseUntyped
        .from('schools')
        .select('name, motto, logo_url, principal_name, principal_signature_url, address, phone, email, next_term_start_date, school_closes_on, school_opens_on, show_overall_report_positions')
        .eq('id', schoolId)
        .maybeSingle();
      if (data) {
        setSchoolInfo({
          name: data.name?.trim() || 'School',
          motto: data.motto || '',
          logo_url: data.logo_url || null,
          principal_name: data.principal_name || '',
          address: data.address || '',
          phone: data.phone || '',
          email: data.email || '',
          next_term_start_date: data.next_term_start_date || null,
          school_closes_on: data.school_closes_on || null,
          school_opens_on: data.school_opens_on || data.next_term_start_date || null,
          show_overall_report_positions: data.show_overall_report_positions,
        });
        setSignatures(prev => ({
          ...prev,
          principal_signature_url: data.principal_signature_url || null,
        }));
      } else {
        setSchoolInfo({ name: 'School' });
      }
    } catch (err: any) {
      try {
        const { data } = await supabaseUntyped
          .from('schools')
          .select('name, motto, logo_url, principal_name, address, phone, email, next_term_start_date, school_closes_on, school_opens_on')
          .eq('id', schoolId)
          .maybeSingle();
        if (data) {
          setSchoolInfo({
            name: data.name?.trim() || 'School',
            motto: data.motto || '',
            logo_url: data.logo_url || null,
            principal_name: data.principal_name || '',
            address: data.address || '',
            phone: data.phone || '',
            email: data.email || '',
            next_term_start_date: data.next_term_start_date || null,
          school_closes_on: data.school_closes_on || null,
          school_opens_on: data.school_opens_on || data.next_term_start_date || null,
          });
        } else {
          setSchoolInfo({ name: 'School' });
        }
      } catch {
        setSchoolInfo({ name: 'School' });
      }
    }
  };

  const fetchSignatures = async (schoolId: string, classTeacherId?: string) => {
    let principalSigUrl: string | null = null;
    try {
      const { data: schoolSig } = await supabaseUntyped
        .from('schools')
        .select('principal_signature_url')
        .eq('id', schoolId)
        .maybeSingle();
      principalSigUrl = schoolSig?.principal_signature_url || null;
    } catch {}

    let teacherSigUrl: string | null = null;
    if (classTeacherId) {
      try {
        const { data: teacherSig } = await supabaseUntyped
          .from('teachers')
          .select('signature_url')
          .eq('profile_id', classTeacherId)
          .maybeSingle();
        teacherSigUrl = teacherSig?.signature_url || null;
      } catch {}
    }

    setSignatures(prev => ({
      ...prev,
      principal_signature_url: principalSigUrl,
      teacher_signature_url: teacherSigUrl,
    }));
  };

  useEffect(() => {
    if (selectedTerm && student) {
      fetchResults();
      fetchTrendData();
    }
  }, [selectedTerm, student]);

  const fetchResults = async () => {
    if (!student || !selectedTerm) return;
    const { data } = await supabaseUntyped
      .from('results')
      .select('*, subjects(name), terms(name, academic_year), school_exams(name, type, result_input_type)')
      .eq('student_id', student.id)
      .eq('school_id', student.school_id)
      .eq('term_id', selectedTerm)
      .order('subjects(name)');
    const combinedRow = (data || []).find((row: any) => row.school_exams?.type === 'combined');
    const reportExamId = combinedRow?.exam_id || null;
    const baseReportRows = reportExamId ? (data || []).filter((row: any) => row.exam_id === reportExamId) : (data || []);
    if (combinedRow?.exam_id) {
      try {
        const combinedData = await fetchCombinedAssessmentData(student.school_id, { id: combinedRow.exam_id, type: 'combined' }, selectedTerm, [student.class_id]);
        setCombinedAssessmentData(combinedData);
      } catch (error) {
        console.warn('Combined assessment columns unavailable for Student report card:', error);
        setCombinedAssessmentData(EMPTY_COMBINED_ASSESSMENT_DATA);
      }
    } else {
      setCombinedAssessmentData(EMPTY_COMBINED_ASSESSMENT_DATA);
    }
    await fetchPreviousAvg();
    // Paged: PostgREST returns at most 1000 rows, and a class-sized result set
    // exceeds that, so an unpaged read would truncate the ranking cohort.
    const classResults = await fetchAllRows((from, to) => supabaseUntyped
      .from('results')
      .select('*, students!inner(is_active, status, id, first_name, last_name), subjects(name)').or('is_active.eq.true,is_active.is.null', { foreignTable: 'students' })
      .eq('class_id', student.class_id)
      .eq('school_id', student.school_id)
      .eq('term_id', selectedTerm)
      .order('created_at')
      .order('id')
      .range(from, to));
    const rankedResults = reportExamId ? classResults.filter((row: any) => row.exam_id === reportExamId) : classResults;
    if (rankedResults && rankedResults.length > 0) {
      setClassBestList(computeBestPerSubject(rankedResults, student?.classes || {}));
    } else {
      setClassBestList([]);
    }
    // Unified ranking: the report card position must match the Student Portal
    // and the Class Summary for the same learner, term and assessment.
    if (rankedResults && rankedResults.length > 0) {
      // Same aggregation as the class summary, so both report the same total.
      const totals = aggregateLearnerTotals(rankedResults, student?.classes || {});
      const ranked = isSeniorCbeClass(student?.classes || {})
        ? rankByPathway(totals, getSchoolLevelBand(student?.classes || {}))
        : rankByUnifiedRule(totals, getSchoolLevelBand(student?.classes || {}));
      const entry = ranked.find((row) => row.studentId === student.id);
      setClassPosition(entry ? entry.position : null);
    } else {
      setClassPosition(null);
    }

    const { data: assignmentRows } = await supabaseUntyped
      .from('teacher_subject_assignments')
      .select('class_id,subject_id,subjects(name),teachers(first_name,last_name)')
      .eq('school_id', student.school_id)
      .eq('class_id', student.class_id)
      .eq('is_active', true);
    const teacherNames = new Map<string, string>();
    (assignmentRows || []).forEach((assignment: any) => {
      const name = `${assignment.teachers?.first_name || ''} ${assignment.teachers?.last_name || ''}`.trim();
      if (name) teacherNames.set(normalizeLearningAreaName(assignment.subjects?.name || assignment.subject_id), name);
    });
    const subjectRanks = new Map<string, { classPosition: number | null; classTotal: number; streamPosition: number | null; streamTotal: number }>();
    const subjectNames = new Set(baseReportRows.map((row: any) => normalizeLearningAreaName(row.subjects?.name || '')).filter(Boolean));
    subjectNames.forEach((subject) => {
      const entries = (rankedResults || []).filter((row: any) => !isExcludedResult(row) && normalizeLearningAreaName(row.subjects?.name || '') === subject).sort((a: any, b: any) => getPercentage(b) - getPercentage(a));
      const targetIndex = entries.findIndex((row: any) => row.student_id === student.id);
      const targetScore = targetIndex >= 0 ? getPercentage(entries[targetIndex]) : null;
      const firstSame = targetScore === null ? -1 : entries.findIndex((row: any) => getPercentage(row) === targetScore);
      subjectRanks.set(subject, { classPosition: firstSame >= 0 ? firstSame + 1 : null, classTotal: entries.length, streamPosition: firstSame >= 0 ? firstSame + 1 : null, streamTotal: entries.length });
    });
    const reportRows = baseReportRows.map((row: any) => {
      const normalized = normalizeLearningAreaName(row.subjects?.name || '');
      const rank = subjectRanks.get(normalized) || { classPosition: null, classTotal: 0, streamPosition: null, streamTotal: 0 };
      const percentage = isExcludedResult(row) ? 0 : getPercentage(row);
      const teacherName = teacherNames.get(normalized) || '—';
      const teacherComment = normalized.toLowerCase().includes('kiswahili')
        ? percentage >= 80 ? 'Kazi bora sana. Endelea hivyo.' : percentage >= 60 ? 'Maendeleo mazuri. Endelea kufanya mazoezi.' : percentage >= 40 ? 'Anahitaji mazoezi zaidi.' : 'Aongeze bidii na aombe msaada.'
        : percentage >= 80 ? 'Excellent work. Keep it up.' : percentage >= 60 ? 'Good progress. Keep practising.' : percentage >= 40 ? 'Needs more practice.' : 'Work harder and seek support.';
      return { ...row, classPosition: rank.classPosition, classTotal: rank.classTotal, streamPosition: rank.streamPosition, streamTotal: rank.streamTotal, teacherName, teacherComment };
    });
    setResults(reportRows);
  };

  const fetchTrendData = async () => {
    if (!student) return;
    const { data: allResults } = await supabaseUntyped
      .from('results')
        .select('percentage, marks, mark_code, out_of, term_id, exam_id, terms(name, academic_year), school_exams(name, type, result_input_type)')
        .eq('student_id', student.id)
        .eq('school_id', student.school_id)
      .order('terms(academic_year)', { ascending: true })
      .order('terms(name)', { ascending: true });
    if (!allResults) {
      setTrendData([]);
      return;
    }

    setTrendData(buildPerformanceTrend(allResults as PerformanceTrendRecord[]));
  };

  const fetchPreviousAvg = async () => {
    if (!student || !selectedTerm || terms.length === 0) { setPreviousAvg(null); return; }
    const sortedTerms = [...terms].sort((a, b) => {
      if (a.academic_year !== b.academic_year) return Number(a.academic_year) - Number(b.academic_year);
      const termNum = (n: string) => n.includes('1') ? 1 : n.includes('2') ? 2 : 3;
      return termNum(a.name) - termNum(b.name);
    });
    const currentIdx = sortedTerms.findIndex(t => t.id === selectedTerm);
    if (currentIdx <= 0) { setPreviousAvg(null); return; }
    const prevTerm = sortedTerms[currentIdx - 1];
    const { data: prevResults } = await supabaseUntyped
      .from('results')
      .select('marks, out_of, percentage, mark_code')
      .eq('student_id', student.id)
      .eq('school_id', student.school_id)
      .eq('term_id', prevTerm.id);
    const numericResults = (prevResults || []).filter((result: any) => !isExcludedResult(result));
    if (!numericResults.length) { setPreviousAvg(null); return; }
    const totalPct = numericResults.reduce((s: number, r: any) => s + (r.percentage ?? (r.out_of > 0 ? (r.marks / r.out_of) * 100 : 0)), 0);
    setPreviousAvg(totalPct / numericResults.length);
  };

  const classDataForGrading = student?.classes || {};
  const is844Class = is844Curriculum(classDataForGrading);
  const band = getSchoolLevelBand(classDataForGrading);
  const isPrimary = band === 'primary';

  const generatePDF = async (fontSize: PdfFontSize = DEFAULT_PDF_FONT_SIZE) => {
    if (!results.length) { toast.error('No results found for this term'); return; }
    setGenerating(true);
    try {
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF();
      configurePdfFontSize(doc, fontSize);
      const term = terms.find(t => t.id === selectedTerm);

      const learnerMetrics = aggregateLearnerTotals(results.map((row: any) => ({ ...row, students: student })), classDataForGrading)[0];
      const rankingDetails = learnerMetrics?.rankingSubjects?.length ? { subjects: learnerMetrics.rankingSubjects, totalMarks: learnerMetrics.rankingTotalMarks || 0, totalPoints: learnerMetrics.rankingTotalPoints || 0 } : undefined;
      // Points-only papers grade from the point (8 = EE1), never from 8%.
      const pointsOnlyCard = learnerMetrics?.pointsOnly === true
        || (results[0]?.school_exams as any)?.result_input_type === 'points';
      const avgPercentage = learnerMetrics?.count
        ? Number(pointsOnlyCard ? (learnerMetrics.avgPoints ?? 0) : learnerMetrics.avgPct)
        : 0;
      const totalPoints = isPrimary ? null : (rankingDetails?.totalPoints ?? learnerMetrics?.totalPoints ?? 0);

      const deviation = learnerMetrics?.count && !pointsOnlyCard && previousAvg !== null ? avgPercentage - previousAvg : null;
      const isNew = deviation === null;
      // Prefer the unified ranking position so the report card cannot disagree
      // with the portal and class summary; fall back to the stored value.
      const position = classPosition ?? results[0]?.class_position ?? results[0]?.position ?? null;
      const positionStr = formatPosition(position, totalStudents || 0);
      const showOverallPositions = schoolInfo.show_overall_report_positions !== false;

      const subjectScores = results.map(r => ({
        name: r.subjects?.name || 'Unknown',
        marks: r.marks,
        out_of: r.out_of,
        mark_code: r.mark_code,
        percentage: isExcludedResult(r) ? 0 : getPercentage(r),
        previousPercentage: null,
      }));
      const sortedBest = subjectScores.filter((result) => !isExcludedResult(result)).sort((a, b) => b.percentage - a.percentage);
      const bestSubject = sortedBest[0]?.name || 'all subjects';
      const weakestSubject = sortedBest[sortedBest.length - 1]?.name || 'some subjects';
      const studentFullName = `${student.first_name} ${student.last_name}`;
      const aiComment = generateUniqueAIComment(
        studentFullName, avgPercentage, deviation, bestSubject, weakestSubject,
        showOverallPositions ? position : null, totalStudents || 0, isNew, classDataForGrading, subjectScores
      );
      const reportRows = results.map((row: any) => ({
        ...row,
        assessmentValues: combinedAssessmentData.values.get(`${student.id}|${normalizeLearningAreaName(row.subjects?.name || '')}`) || {},
      }));

      await renderSharedReportCard({
        doc, schoolInfo, signatures, classData: classDataForGrading, band,
        learner: { name: studentFullName, photoUrl: student.photo_url || null, admissionNumber: student.admission_number || 'N/A', classLabel: formatClassStream(classDataForGrading), termName: term?.name || '', academicYear: term?.academic_year || '', positionLabel: positionStr, assessmentLabel: results[0]?.school_exams?.name || undefined, assessmentNumber: student.assessment_number || null },
        rows: reportRows, average: avgPercentage, totalPoints, trendData, aiComment, showOverallPositions,
        summaryPositionLabel: `${position || '—'}/${totalStudents || '—'}`,
        hideMarks: (results[0]?.school_exams as any)?.result_input_type === 'points',
        rankingDetails,
        previousComparison: { showDeviation: previousAvg !== null, assessmentColumns: combinedAssessmentData.columns },
        studentInfoOptions: { hideMarks: (results[0]?.school_exams as any)?.result_input_type === 'points', classPosition: `${position || '—'}/${totalStudents || '—'}`, showPoints: !isPrimary, totalMarks: rankingDetails ? `${Math.round(rankingDetails.totalMarks)} marks out of 700` : undefined, totalPoints: rankingDetails ? `${rankingDetails.totalPoints} points out of ${rankingPointsMaxForClass(classDataForGrading)}` : undefined, pathway: student.pathway, track: student.track, overallGrade: learnerMetrics?.count ? (() => { const grade: any = pointsOnlyCard ? gradeFromPoints(avgPercentage, classDataForGrading) : calculateGradeForClass(avgPercentage, classDataForGrading); return 'subLevel' in grade ? grade.subLevel : grade.grade; })() : 'N/A', showPathway: usesSevenSubjectRanking(classDataForGrading) && !is844Class, is844: is844Class, showOverallPositions },
      });

      doc.save(`report_card_${student.first_name}_${student.last_name}_${term?.name}.pdf`);
      toast.success('Report card downloaded!');
    } catch (err: any) {
      toast.error('Failed to generate PDF: ' + err.message);
      console.error(err);
    }
    setGenerating(false);
  };

  if (loading) return <div className="flex items-center justify-center h-64"><Loader2 className="w-8 h-8 animate-spin text-blue-600" /></div>;

  return (
    <div className="space-y-6 -m-2 p-2 sm:p-4 rounded-3xl bg-gradient-to-br from-slate-50 via-sky-50/50 to-emerald-50/40 min-h-full">
      <div>
        <h1 className="text-2xl font-bold text-[#111111]">Learner Report Card</h1>
        <p className="text-sm text-[#666666]">Download your official academic report card</p>
      </div>

      {schoolInfo.logo_url && (
        <div className="bg-white rounded-2xl p-4 shadow-[4px_4px_0px_0px_rgba(0,0,0,0.08)] flex items-center gap-4">
          <img src={schoolInfo.logo_url} alt="School Logo" className="h-12 w-auto object-contain" />
          <div>
            <p className="font-semibold text-[#111111]">{schoolInfo.name}</p>
            {schoolInfo.motto && <p className="text-xs text-[#666666] italic">"{schoolInfo.motto}"</p>}
          </div>
        </div>
      )}

      {student && (
        <div className="bg-white rounded-2xl p-6 shadow-[4px_4px_0px_0px_rgba(0,0,0,0.08)]">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-lg font-bold text-[#111111]">{student.first_name} {student.last_name}</h2>
              <p className="text-sm text-[#666666]">Assessment #: {student.admission_number}</p>
              <p className="text-sm text-[#666666]">Class: {formatClassStream(student.classes)}</p>
              {results[0]?.school_exams?.name && (
                <p className="text-sm font-semibold text-[#6A1B9A] mt-1">Assessment: {results[0].school_exams.name}</p>
              )}
            </div>
            {zoomPhoto && <PhotoZoomModal photoUrl={zoomPhoto} altText={student.first_name} onClose={() => setZoomPhoto(null)} />}
            {student.photo_url && !photoLoadError ? (
              <img
                src={student.photo_url}
                alt={student.first_name}
                onError={() => setPhotoLoadError(true)}
                className="w-20 h-20 rounded-full object-cover border-2 border-blue-200 cursor-zoom-in hover:border-blue-400 hover:shadow-lg transition-all"
                onClick={() => setZoomPhoto(student.photo_url)}
                title="Click to zoom"
              />
            ) : (
              <div className="w-20 h-20 bg-blue-100 rounded-full flex items-center justify-center">
                <span className="text-2xl font-bold text-blue-600">{student.first_name?.[0]}{student.last_name?.[0]}</span>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl p-6 shadow-[4px_4px_0px_0px_rgba(0,0,0,0.08)]">
        <h3 className="font-semibold text-[#111111] mb-4">Select Term</h3>
        <select
          value={selectedTerm}
          onChange={e => setSelectedTerm(e.target.value)}
          className="w-full md:w-64 px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB] bg-white"
        >
          <option value="">Select Term</option>
          {terms.map(t => <option key={t.id} value={t.id}>{t.name} {t.academic_year}</option>)}
        </select>
      </div>

      {results.length > 0 && (
        <div className="bg-white rounded-2xl p-6 shadow-[4px_4px_0px_0px_rgba(0,0,0,0.08)]">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-[#111111]">
              Results Preview ({results.length} subjects)
              {results[0]?.school_exams?.name && (
                <span className="ml-2 text-xs text-blue-600 bg-blue-50 px-2 py-1 rounded-full">
                  {results[0]?.school_exams?.name}
                </span>
              )}
            </h3>
            <div className="flex gap-2">
              <button
                onClick={() => setShowFontSizeDialog(true)}
                disabled={generating}
                className="flex items-center gap-2 bg-[#2563EB] text-white px-5 py-2.5 rounded-xl text-sm font-medium hover:bg-[#1d4ed8] disabled:opacity-50"
              >
                {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                {generating ? 'Generating...' : 'Download PDF'}
              </button>
              <button
                onClick={() => {
                  const term = terms.find(t => t.id === selectedTerm);
                  const avg = results.length ? Math.round(results.reduce((s, r) => s + getPercentage(r), 0) / results.length) : 0;
                  const text = encodeURIComponent(`My Zamifu Analytics Report Card\nTerm: ${term?.name || ''} ${term?.academic_year || ''}\nAverage: ${avg}%\nView at: ${window.location.origin}`);
                  window.open(`https://wa.me/?text=${text}`, '_blank');
                }}
                className="flex items-center gap-2 bg-green-600 text-white px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-green-700"
              >
                <Share2 className="w-4 h-4" />
                WhatsApp
              </button>
            </div>
          </div>

          {/* Trend Graph */}
          {trendData.length >= 2 && (
            <div className="mb-4 p-4 bg-gray-50 rounded-xl">
              <p className="text-xs font-semibold text-gray-600 mb-2">Performance Trend</p>
              <div className="flex items-end gap-3 h-24">
                {trendData.map((t, i) => {
                  const height = Math.max(10, (t.avg / 100) * 80);
                  return (
                    <div key={i} className="flex-1 flex flex-col items-center gap-1">
                      <span className="text-xs font-bold text-blue-600">{t.avg.toFixed(0)}%</span>
                      <div className="w-full bg-blue-200 rounded-t" style={{ height: `${height}px` }} />
                      <span className="text-xs text-gray-500 truncate max-w-full">{t.term}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <th className="text-left text-xs font-medium text-[#666666] uppercase py-2 px-3">{is844Class ? 'Subject' : 'Learning Area'}</th>
                  <th className="text-left text-xs font-medium text-[#666666] uppercase py-2 px-3">Marks</th>
                  <th className="text-left text-xs font-medium text-[#666666] uppercase py-2 px-3">%</th>
                  <th className="text-left text-xs font-medium text-[#666666] uppercase py-2 px-3">{is844Class ? '8-4-4 Grade' : 'CBE Grade'}</th>
                  {!isPrimary && <th className="text-left text-xs font-medium text-[#666666] uppercase py-2 px-3">Points</th>}
                  <th className="text-left text-xs font-medium text-[#666666] uppercase py-2 px-3">Descriptor</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r, i) => {
                  const percentage = getPercentage(r);
                  const markCode = String(r.mark_code || '').toUpperCase();
                  const activeGrade = calculateGradeForClass(percentage, classDataForGrading);
                  const grading = { grade: markCode === 'X' || markCode === 'Y' ? markCode : ('subLevel' in activeGrade ? activeGrade.subLevel : activeGrade.grade), points: markCode ? 0 : activeGrade.points, descriptor: markCode === 'X' ? 'Missing marks / absent' : markCode === 'Y' ? 'Cheated examination' : activeGrade.descriptor };
                  return (
                    <tr key={i} className="border-b border-gray-50 hover:bg-gray-50">
                      <td className="py-2 px-3 font-medium">{r.subjects?.name === 'Creative Arts' ? 'C-Arts' : r.subjects?.name}</td>
                      <td className="py-2 px-3">{markCode || r.marks}</td>
                      <td className="py-2 px-3">{markCode || `${percentage}%`}</td>
                      <td className="py-2 px-3">
                        <span className={`text-xs font-bold px-2 py-1 rounded-full ${
                          grading.grade.startsWith('EE') || grading.grade.startsWith('A') ? 'bg-green-100 text-green-700' :
                          grading.grade.startsWith('ME') || grading.grade.startsWith('B') || grading.grade.startsWith('C') ? 'bg-blue-100 text-blue-700' :
                          grading.grade.startsWith('AE') || grading.grade.startsWith('D') ? 'bg-orange-100 text-orange-700' :
                          'bg-red-100 text-red-700'
                        }`}>{grading.grade}</span>
                      </td>
                      {!isPrimary && <td className="py-2 px-3">{grading.points ?? '—'}</td>}
                      <td className="py-2 px-3 text-xs text-gray-600">{grading.descriptor}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {classBestList.filter(b => b.studentId === student?.id).length > 0 && (
            <div className="mt-4 p-4 bg-yellow-50 border border-yellow-200 rounded-xl">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-lg">🏆</span>
                <span className="text-sm font-bold text-yellow-800">Your Achievements This Term</span>
              </div>
              {classBestList.filter(b => b.studentId === student?.id).map((b, i) => (
                <div key={i} className="text-sm text-yellow-900">
                  You were the best in <strong>{b.subjectName}</strong>: {b.percentage}% — {b.gradeLabel}{!isPrimary && b.points !== null ? ` (${b.points} pts)` : ''}
                </div>
              ))}
            </div>
          )}

          {previousAvg !== null && (
            <div className="mt-4 p-3 bg-blue-50 rounded-xl text-sm text-blue-700">
              <strong>Deviation from previous term:</strong> {
                (() => {
                  const totalPct = results.reduce((s, r) => s + getPercentage(r), 0);
                  const avg = results.length ? totalPct / results.length : 0;
                  const dev = avg - previousAvg;
                  return dev >= 0 ? `▲ +${dev.toFixed(1)}% improvement` : `▼ ${dev.toFixed(1)}% drop`;
                })()
              } (Previous term avg: {previousAvg.toFixed(1)}%)
            </div>
          )}
        </div>
      )}
      {showFontSizeDialog && (
        <PdfFontSizeDialog
          open
          title="Download Report Card"
          description="Choose the font size for your downloaded report card. The default and recommended size is 14."
          onCancel={() => setShowFontSizeDialog(false)}
          onConfirm={async (fontSize) => {
            await generatePDF(fontSize);
            setShowFontSizeDialog(false);
          }}
        />
      )}

      {results.length === 0 && selectedTerm && (
        <div className="bg-white rounded-2xl p-8 shadow-[4px_4px_0px_0px_rgba(0,0,0,0.08)] text-center">
          <FileText className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <p className="text-sm text-[#666666]">No results found for this term. Results will appear here once your teacher uploads them.</p>
        </div>
      )}
    </div>
  );
}
