import { supabaseUntyped } from '@/lib/supabase/client';
import { normalizeLearningAreaName } from '@/lib/learningAreas';
import { fetchAllRows } from '@/lib/paginatedQuery';

export type CombinedAssessmentMetric = { marks: number; outOf: number; percentage: number };
export type CombinedAssessmentData = {
  columns: { id: string; label: string }[];
  values: Map<string, Record<string, CombinedAssessmentMetric>>;
};

export const EMPTY_COMBINED_ASSESSMENT_DATA: CombinedAssessmentData = { columns: [], values: new Map() };
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID_PATTERN.test(value);

export async function fetchCombinedAssessmentData(
  schoolId: string,
  exam: any,
  termId: string,
  classIds: string[],
): Promise<CombinedAssessmentData> {
  const safeClassIds = classIds.filter(isUuid);
  if (!isUuid(schoolId) || !isUuid(exam?.id) || exam.type !== 'combined' || !isUuid(termId) || !safeClassIds.length) {
    return EMPTY_COMBINED_ASSESSMENT_DATA;
  }
  const { data: components, error: componentError } = await supabaseUntyped
    .from('school_exam_components')
    .select('source_exam_id, weight, component_order')
    .eq('school_id', schoolId)
    .eq('combined_exam_id', exam.id)
    .order('component_order', { ascending: true });
  if (componentError) throw componentError;
  const sourceIds = (components || []).map((component: any) => component.source_exam_id).filter(isUuid);
  if (!sourceIds.length) return EMPTY_COMBINED_ASSESSMENT_DATA;
  const { data: sourceExams, error: sourceExamError } = await supabaseUntyped
    .from('school_exams')
    .select('id, name')
    .eq('school_id', schoolId)
    .in('id', sourceIds);
  if (sourceExamError) throw sourceExamError;
  const sourceExamNames = new Map((sourceExams || []).map((source: any) => [source.id, source.name]));
  const rows = await fetchAllRows((from, to) => supabaseUntyped
    .from('results')
    .select('student_id, exam_id, percentage, marks, out_of, subjects(name)')
    .eq('school_id', schoolId)
    .eq('term_id', termId)
    .in('class_id', safeClassIds)
    .in('exam_id', sourceIds)
    .range(from, to));
  const values = new Map<string, Record<string, CombinedAssessmentMetric>>();
  rows.forEach((row: any) => {
    const subject = normalizeLearningAreaName(row.subjects?.name || '');
    if (!row.student_id || !subject) return;
    const outOf = Number(row.out_of) > 0 ? Number(row.out_of) : 100;
    const marks = row.marks != null
      ? Number(row.marks)
      : Number(row.percentage || 0) * outOf / 100;
    const key = `${row.student_id}|${subject}`;
    const examId = String(row.exam_id);
    const previous = values.get(key)?.[examId];
    const combinedMarks = (previous?.marks || 0) + marks;
    const combinedOutOf = (previous?.outOf || 0) + outOf;
    values.set(key, {
      ...(values.get(key) || {}),
      [examId]: {
        marks: combinedMarks,
        outOf: combinedOutOf,
        percentage: combinedOutOf > 0 ? combinedMarks / combinedOutOf * 100 : 0,
      },
    });
  });
  const columns = (components || []).map((component: any) => ({
    id: String(component.source_exam_id),
    label: sourceExamNames.get(component.source_exam_id) || 'Assessment',
  }));
  return { columns, values };
}
