import { calculatePathwayPerformance, strongestPathway } from './pathwayPerformance';

export type Curriculum = 'CBE' | '844';
export type SchoolLevelBand = 'primary' | 'junior' | 'senior';

/** Resolve a grade/form from both current and legacy streamed-class fields. */
export function getClassGradeNumber(classData?: {
  grade_level?: number | string | null;
  level?: number | string | null;
  name?: string | null;
  stream?: string | null;
  stream_name?: string | null;
}): number {
  const candidates = [classData?.grade_level, classData?.level, classData?.name, classData?.stream, classData?.stream_name];
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate)) return candidate;
    const text = String(candidate ?? '').trim();
    if (!text) continue;
    const direct = Number(text);
    if (Number.isFinite(direct)) return direct;
    const labelled = text.match(/(?:grade|class|form|year)\s*[-_]?\s*(\d{1,2})/i);
    if (labelled) return Number(labelled[1]);
    const numeric = text.match(/\b(\d{1,2})\b/);
    if (numeric) return Number(numeric[1]);
  }
  return 0;
}

/**
 * Returns true only for 8-4-4 Form 3/Form 4 classes.
 *
 * Traditional Form 3/Form 4 presets store an empty curriculum value in Kimatu,
 * while CBE Grade 11/12 use an explicit CBE value. Use the canonical Form label
 * to recognize legacy 8-4-4 classes without leaking that scale into CBE grades
 * or Forms 1-2.
 */
export function is844Curriculum(classData?: {
  curriculum?: string | null;
  grade_level?: number | string | null;
  level?: number | string | null;
  name?: string | null;
  stream?: string | null;
  stream_name?: string | null;
}): boolean {
  const curriculum = String(classData?.curriculum || '').trim().toUpperCase();
  const normalizedCurriculum = curriculum.replace(/[^A-Z0-9]/g, '');
  const name = String(classData?.name || '').toLowerCase();
  const isForm3Or4 = /\bform\s*(?:3|three|4|four)\b/i.test(name);

  // Classes.tsx stores traditional Form 3/4 presets with curriculum: ''. An
  // explicit CBE value always wins; blank or 8-4-4 values plus a Form label
  // select the legacy A-E grading system.
  if (isForm3Or4 && (normalizedCurriculum === '' || normalizedCurriculum === '844')) return true;
  if (normalizedCurriculum !== '844') return false;

  const parsedLevel = getClassGradeNumber(classData);

  // Kimatu's 8-4-4 setup maps Form 3/Form 4 to grade levels 11/12, while
  // older school records may store the form number directly as 3/4.
  return parsedLevel === 3 || parsedLevel === 4 || parsedLevel === 11 || parsedLevel === 12;
}

/**
 * Returns the grading/curriculum scope used when forming same-level cohorts.
 * CBE and eligible 8-4-4 classes must never share an all-stream group merely
 * because their stored numeric level happens to match.
 */
export function curriculumScopeKey(classData?: Parameters<typeof is844Curriculum>[0]): 'CBE' | '844' {
  return is844Curriculum(classData) ? '844' : 'CBE';
}

/** Stable level + curriculum key for all-stream and comparison cohorts. */
export function curriculumCohortKey(classData?: Parameters<typeof is844Curriculum>[0]): string {
  const parsedLevel = getClassGradeNumber(classData);
  const name = String(classData?.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const levelKey = parsedLevel > 0 ? String(parsedLevel) : `name:${name || 'unassigned'}`;
  return `${curriculumScopeKey(classData)}:${levelKey}`;
}

export interface NumericGrade844 {
  grade: string;
  points: number;
  descriptor: string;
  band: '844';
}

export interface CompetencyGrade {
  subLevel: string;
  grade: 'EE' | 'ME' | 'AE' | 'BE';
  points: number;
  descriptor: string;
  band: SchoolLevelBand;
}

function normalizePercentage(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function getSchoolLevelBand(classData?: { curriculum?: Curriculum | string | null; grade_level?: number | string | null; level?: number | string | null; name?: string | null }): SchoolLevelBand {
  // 8-4-4 curriculum: treat Form 1-4 as senior band for CBE display
  if (is844Curriculum(classData)) return 'senior';
  // Use grade_level first (new column), fall back to level (legacy)
  const rawLevel = classData?.grade_level ?? classData?.level;
  const parsedLevel = typeof rawLevel === 'number' ? rawLevel : parseInt(String(rawLevel || '').replace(/[^0-9]/g, ''), 10);

  // Playgroup (-3), PP1 (-2), PP2 (-1), and legacy pre-primary (0) use the Primary/Pre-Primary band.
  const name = String(classData?.name || '').toLowerCase();
  if (/playgroup|pp1|pp2|pre.?primary/i.test(name)) return 'primary';

  // Primary School: PP1, PP2, Grades 1-6 — marks only, no points
  if (Number.isFinite(parsedLevel) && parsedLevel >= -3 && parsedLevel <= 6) return 'primary';

  // Junior School: Grades 7-9 — 8-level scale with points
  if (Number.isFinite(parsedLevel) && parsedLevel >= 7 && parsedLevel <= 9) return 'junior';

  // Senior School: Grades 10-12 — same 8-level scale as Junior
  if (Number.isFinite(parsedLevel) && parsedLevel >= 10 && parsedLevel <= 12) return 'senior';

  // Fallback: parse from class name
  if (/senior|grade\s*1[012]|\b1[012]\b/.test(name)) return 'senior';
  if (/junior|jss|grade\s*[789]|\b[789]\b/.test(name)) return 'junior';
  if (/playgroup|pp1|pp2|pre.?primary|grade\s*[1-6]/i.test(name)) return 'primary';
  // 8-4-4 form names (fallback if curriculum not set)
  if (/form\s*[34]/i.test(name)) return 'senior';
  if (/form\s*[12]/i.test(name)) return 'junior';
  return 'primary';
}

/**
 * PRIMARY SCHOOL (PP1, PP2, Grades 1-6): MARKS ONLY — NO points shown to users.
 * EE: 76-100%, ME: 51-75%, AE: 26-50%, BE: 0-25%
 *
 * JUNIOR SCHOOL (Grades 7-9): 8-level scale WITH points.
 * EE1=8, EE2=7, ME1=6, ME2=5, AE1=4, AE2=3, BE1=2, BE2=1
 *
 * SENIOR SCHOOL (Grades 10-12): Same 8-level scale as Junior WITH points.
 * EE1=8, EE2=7, ME1=6, ME2=5, AE1=4, AE2=3, BE1=2, BE2=1
 */
export function calculateCompetencyGrade(score: number, band: SchoolLevelBand = 'primary'): CompetencyGrade {
  const percentage = normalizePercentage(score);

  if (band === 'junior' || band === 'senior') {
    // Junior/Senior (Grades 7-12): 8-level scale with points
    if (percentage >= 90) return { subLevel: 'EE1', grade: 'EE', points: 8, descriptor: 'Exceeding Expectation', band };
    if (percentage >= 75) return { subLevel: 'EE2', grade: 'EE', points: 7, descriptor: 'Exceeding Expectation', band };
    if (percentage >= 58) return { subLevel: 'ME1', grade: 'ME', points: 6, descriptor: 'Meeting Expectation', band };
    if (percentage >= 41) return { subLevel: 'ME2', grade: 'ME', points: 5, descriptor: 'Meeting Expectation', band };
    if (percentage >= 31) return { subLevel: 'AE1', grade: 'AE', points: 4, descriptor: 'Approaching Expectation', band };
    if (percentage >= 21) return { subLevel: 'AE2', grade: 'AE', points: 3, descriptor: 'Approaching Expectation', band };
    if (percentage >= 11) return { subLevel: 'BE1', grade: 'BE', points: 2, descriptor: 'Below Expectation', band };
    return { subLevel: 'BE2', grade: 'BE', points: 1, descriptor: 'Below Expectation', band };
  }

  // Primary (PP1, PP2, Grades 1-6): MARKS ONLY — 4 competency descriptors, NO points shown.
  // EE: 76-100%, ME: 51-75%, AE: 26-50%, BE: 0-25%
  if (percentage >= 76) return { subLevel: 'EE', grade: 'EE', points: 0, descriptor: 'Exceeding Expectation', band };
  if (percentage >= 51) return { subLevel: 'ME', grade: 'ME', points: 0, descriptor: 'Meeting Expectation', band };
  if (percentage >= 26) return { subLevel: 'AE', grade: 'AE', points: 0, descriptor: 'Approaching Expectation', band };
  return { subLevel: 'BE', grade: 'BE', points: 0, descriptor: 'Below Expectation', band };
}

export function calculateResultGrades(percentage: number, classData?: { curriculum?: Curriculum | string | null; grade_level?: number | string | null; level?: number | string | null; name?: string | null }) {
  const band = getSchoolLevelBand(classData);
  const cbeGrade = calculateCompetencyGrade(percentage, band);
  const grade844 = is844Curriculum(classData) ? calculate844Grade(percentage) : undefined;
  return { band, cbeGrade, grade844 };
}

export function calculate844Grade(score: number): NumericGrade844 {
  const percentage = normalizePercentage(score);
  // Strict 8-4-4 (KNEC) scale: every grade carries the points below, so a
  // seven-subject report totals 84 points (12 x 7), not 56.
  if (percentage >= 80) return { grade: 'A', points: 12, descriptor: 'Excellent', band: '844' };
  if (percentage >= 75) return { grade: 'A-', points: 11, descriptor: 'Very Good', band: '844' };
  if (percentage >= 70) return { grade: 'B+', points: 10, descriptor: 'Good', band: '844' };
  if (percentage >= 65) return { grade: 'B', points: 9, descriptor: 'Good', band: '844' };
  if (percentage >= 60) return { grade: 'B-', points: 8, descriptor: 'Good', band: '844' };
  if (percentage >= 55) return { grade: 'C+', points: 7, descriptor: 'Average', band: '844' };
  if (percentage >= 50) return { grade: 'C', points: 6, descriptor: 'Average', band: '844' };
  if (percentage >= 45) return { grade: 'C-', points: 5, descriptor: 'Average', band: '844' };
  if (percentage >= 40) return { grade: 'D+', points: 4, descriptor: 'Below Average', band: '844' };
  if (percentage >= 35) return { grade: 'D', points: 3, descriptor: 'Below Average', band: '844' };
  if (percentage >= 30) return { grade: 'D-', points: 2, descriptor: 'Below Average', band: '844' };
  return { grade: 'E', points: 1, descriptor: 'Poor', band: '844' };
}

export type DisplayGrade = NumericGrade844 | CompetencyGrade;

/** Calculate the grade used by a result surface for this exact class. */
export function calculateGradeForClass(
  score: number,
  classData?: Parameters<typeof getSchoolLevelBand>[0],
): DisplayGrade {
  return is844Curriculum(classData)
    ? calculate844Grade(score)
    : calculateCompetencyGrade(score, getSchoolLevelBand(classData));
}

/** Display label for either the Form 3/Form 4 8-4-4 scale or CBE. */
export function gradeLabelForClass(
  score: number,
  classData?: Parameters<typeof getSchoolLevelBand>[0],
): string {
  const grade = calculateGradeForClass(score, classData);
  return 'subLevel' in grade ? grade.subLevel : grade.grade;
}

/** Points for ranking/tie-breaks on the class's active grading system. */
export function gradePointsForClass(
  score: number,
  classData?: Parameters<typeof getSchoolLevelBand>[0],
): number {
  return calculateGradeForClass(score, classData).points;
}

/** Maximum points available for one learning area on the class's scale. */
export function gradePointsMaxForClass(
  classData?: Parameters<typeof getSchoolLevelBand>[0],
): number {
  if (is844Curriculum(classData)) return 12;
  return getSchoolLevelBand(classData) === 'primary' ? 0 : 8;
}

// Descriptive alias for callers that prefer a getter-style helper name.
export const getMaxPointsForClass = gradePointsMaxForClass;

/**
 * Maximum points a seven-subject ranking can reach on this class's scale.
 * 8-4-4 = 84 (12 per subject); CBE senior/junior = 56 (8 per subject);
 * primary = 0 because primary reports carry no points.
 */
export function rankingPointsMaxForClass(
  classData?: Parameters<typeof getSchoolLevelBand>[0],
): number {
  const perSubject = gradePointsMaxForClass(classData);
  return perSubject > 0 ? 7 * perSubject : 0;
}

export function gradeDisplayLabel(
  band: SchoolLevelBand,
  classData?: Parameters<typeof getSchoolLevelBand>[0],
): string {
  if (is844Curriculum(classData)) return '8-4-4 Grade';
  if (band === 'senior') return 'Senior CBE Grade';
  if (band === 'junior') return 'Junior CBE Grade';
  return 'Primary CBE Grade';
}

// ── Subject-Specific AI Comment Generator ────────────────────────────────────

export interface SubjectResult {
  name: string;
  percentage: number;
  grade?: string;
  previousPercentage?: number | null;
}

function getSubjectAdvice(subjectName: string, band: SchoolLevelBand): string {
  const name = subjectName.toLowerCase();
  if (name.includes('math')) return 'practice daily arithmetic and work through past assessment papers';
  if (name.includes('english') || name.includes('composition') || name.includes('grammar')) return 'read more books, practice writing compositions, and review grammar rules';
  if (name.includes('kiswahili') || name.includes('insha') || name.includes('sarufi')) return 'practice speaking Kiswahili daily and review vocabulary';
  if (name.includes('science') || name.includes('biology') || name.includes('chemistry') || name.includes('physics')) return 'review key concepts, conduct practical exercises, and ask your teacher for extra help';
  if (name.includes('history') || name.includes('social')) return 'create summary notes and practice answering past questions';
  if (name.includes('geography')) return 'study maps and practice describing geographical features';
  if (name.includes('agriculture')) return 'review farming concepts and practical applications';
  if (name.includes('art') || name.includes('creative')) return 'practice regularly and explore different techniques';
  if (name.includes('computer') || name.includes('ict')) return 'practice hands-on exercises and review theoretical concepts';
  if (name.includes('religious') || name.includes('cre') || name.includes('ire')) return 'review key teachings and practice essay writing';
  if (name.includes('business')) return 'review business concepts and practice calculations';
  return 'review class notes, complete all assignments, and seek extra help from your teacher';
}

function getGradeLabel(pct: number, band: SchoolLevelBand): string {
  const g = calculateCompetencyGrade(pct, band);
  return g.subLevel;
}

/**
 * ENHANCED AI Comment Generator that:
 * - Congratulates on BEST learning area
 * - Identifies and addresses ALL weak learning areas (not just top 2)
 * - Gives SPECIFIC advice for each weak learning area
 * - Identifies failing learning areas and recommends parent-teacher meeting
 * - Compares with previous term performance
 * - Adapts language to curriculum level
 * - Includes class position and encouragement
 * - Uses ACTUAL subject grade for the specific subject mentioned (not average)
 * - Includes pathway performance sentence
 */
export function generateSubjectSpecificComment(
  studentName: string,
  subjects: SubjectResult[],
  avgPct: number,
  position: number | null,
  totalStudents: number,
  classData?: any
): string {
  const band = getSchoolLevelBand(classData);
  const isPrimary = band === 'primary';
  // 8-4-4 (Form 3/4) reports must never quote CBE competency levels such as EE2 or
  // ME1. They use the KNEC grade scale (A, A-, B+ ... E) instead. CBE keeps its
  // competency sub-levels exactly as before.
  const is844 = is844Curriculum(classData);
  const gradeFor = (pct: number): string => (is844 ? calculate844Grade(pct).grade : getGradeLabel(pct, band));
  const areasWord = is844 ? 'subjects' : 'learning areas';

  if (!subjects || subjects.length === 0) {
    return `${studentName}, keep working hard and striving for excellence in all your ${areasWord}!`;
  }

  // Sort subjects by percentage
  const sorted = [...subjects].sort((a, b) => b.percentage - a.percentage);
  const best = sorted[0];

  // Identify weak subjects (below ME threshold)
  const weakThreshold = isPrimary ? 41 : 41;
  const failThreshold = isPrimary ? 21 : 21;
  const weakSubjects = sorted.filter(s => s.percentage < weakThreshold);
  const failingSubjects = sorted.filter(s => s.percentage < failThreshold);

  // Identify dropping subjects (worse than previous term)
  const droppingSubjects = subjects.filter(s =>
    s.previousPercentage !== null && s.previousPercentage !== undefined &&
    s.percentage < s.previousPercentage - 5
  );

  // FIX Issue 1: Use ACTUAL grade for the specific subject mentioned (not the average grade)
  // When a subject is referenced in the comment, fetch its actual grade, not the overall average.
  const getActualSubjectGrade = (subjectName: string): string => {
    const subjectResult = subjects.find(s =>
      s.name.toLowerCase().includes(subjectName.toLowerCase()) ||
      subjectName.toLowerCase().includes(s.name.toLowerCase())
    );
    if (subjectResult) {
      return gradeFor(subjectResult.percentage);
    }
    return gradeFor(avgPct);
  };

  const bestGrade = gradeFor(best.percentage);
  let comment = '';
  const firstName = studentName.split(' ')[0] || studentName;

  // Opening: congratulate on best subject — use ACTUAL grade for that subject
  if (isPrimary) {
    comment += `${firstName}, you did very well in ${best.name} (${best.percentage.toFixed(0)}% — ${bestGrade}). `;
  } else {
    comment += `${firstName}, you excelled in ${best.name} (${best.percentage.toFixed(0)}% — ${bestGrade}). `;
  }

  // Address failing subjects first (most urgent) — MENTION ALL
  if (failingSubjects.length > 0) {
    const failNames = failingSubjects.map(s => {
      return `${s.name} (${s.percentage.toFixed(0)}%)`;
    }).join(', ');

    if (isPrimary) {
      comment += `However, your scores in ${failNames} need immediate attention. `;
      failingSubjects.forEach(s => {
        comment += `In ${s.name}, ${getSubjectAdvice(s.name, band)}. `;
      });
      comment += is844
        ? `Let's work together to raise these grades next term. `
        : `Let's work together to bring these up to ME level. `;
    } else {
      comment += `However, your performance in ${failNames} needs immediate attention. `;
      failingSubjects.forEach(s => {
        comment += `In ${s.name}, ${getSubjectAdvice(s.name, band)}. `;
      });
      comment += `Please seek extra help from your teacher and dedicate more study time. `;
    }
  } else if (weakSubjects.length > 0) {
    // Address weak (but not failing) subjects — MENTION ALL WITH SPECIFIC ADVICE
    const weakNames = weakSubjects.map(s => {
      return `${s.name} (${s.percentage.toFixed(0)}%)`;
    }).join(', ');

    if (isPrimary) {
      comment += is844
        ? `Let's work harder on ${weakNames} to raise ${weakSubjects.length === 1 ? 'that grade' : 'those grades'} next term. `
        : `Let's work harder on ${weakNames} to bring ${weakSubjects.length === 1 ? 'it' : 'them'} up to ME level. `;
      weakSubjects.forEach(s => {
        comment += `In ${s.name}, ${getSubjectAdvice(s.name, band)}. `;
      });
    } else {
      comment += `Focus more on ${weakNames}. `;
      weakSubjects.forEach(s => {
        comment += `In ${s.name}, ${getSubjectAdvice(s.name, band)}. `;
      });
    }
  } else {
    // All subjects above threshold
    comment += `Keep maintaining this excellent standard across all your ${areasWord}. `;
  }

  // Address dropping subjects (if not already mentioned)
  const droppingNotMentioned = droppingSubjects.filter(s =>
    !weakSubjects.find(w => w.name === s.name) && !failingSubjects.find(f => f.name === s.name)
  );
  if (droppingNotMentioned.length > 0) {
    droppingNotMentioned.forEach(drop => {
      const prevPct = drop.previousPercentage!;
      comment += `Note that your ${drop.name} grade dropped from ${prevPct.toFixed(0)}% to ${drop.percentage.toFixed(0)}% — let's review the topics you struggled with this term. `;
    });
  }

  // Use the same pathway mapping, denominator and highest-score rule as the
  // report-card profile so the advisory always matches the strongest flag.
  const pathwayPerformance = calculatePathwayPerformance(subjects);
  const bestPathway = strongestPathway(pathwayPerformance);
  // Pathway/track is a CBE senior-school construct; 8-4-4 report cards have none.
  if (!is844 && bestPathway && bestPathway.outOf > 0) {
    comment += `Your best-performed pathway is ${bestPathway.pathway} (${bestPathway.percentage.toFixed(1)}%), showing strong potential. `;
  }

  // Closing encouragement with position
  if (position && totalStudents > 0) {
    if (position === 1) {
      comment += `Congratulations on ranking 1st out of ${totalStudents} students — keep up the outstanding work!`;
    } else if (position <= 3) {
      const suffix = position === 2 ? 'nd' : 'rd';
      comment += `Well done for ranking ${position}${suffix} out of ${totalStudents} students. Aim for the top!`;
    } else if (position <= Math.ceil(totalStudents * 0.3)) {
      comment += `You are in the top 30% of the class. With more focus on your weak areas, you can climb even higher!`;
    } else {
      comment += `With consistent effort and focus on your weak subjects, you will achieve much better results next term!`;
    }
  } else {
    comment += `Keep working hard and never give up — your best is yet to come!`;
  }

  return comment;
}

// ── Required Learning Areas (configured denominator) ───────────────────────
// Junior School is the one deliberate exception: IRE and CRE are optional
// alternatives, so its reported denominator is always nine learning areas.
// Every other level must use the school's configured area count. Callers should
// pass the count they derive from the class/assessment configuration; returning
// null when it is unavailable prevents this helper from inventing a national
// default such as 500 marks.
export function getRequiredLearningAreas(classData?: {
  curriculum?: Curriculum | string | null;
  grade_level?: number | string | null;
  level?: number | string | null;
  name?: string | null;
}, configuredCount?: number | null): number | null {
  const rawLevel = classData?.grade_level ?? classData?.level;
  const grade = typeof rawLevel === 'number'
    ? rawLevel
    : parseInt(String(rawLevel ?? '').replace(/[^0-9-]/g, ''), 10);

  if (Number.isFinite(grade) && grade >= 7 && grade <= 9) return 9;

  const name = String(classData?.name || '').toLowerCase();
  if (/junior|jss|grade\s*[789]/.test(name)) return 9;
  if (Number.isFinite(configuredCount) && Number(configuredCount) > 0) return Math.floor(Number(configuredCount));
  if (/senior|grade\s*1[012]/.test(name)) return null;
  return null;
}

// ── Learning Area Performance status band ────────────────────────────────────
// Maps a competency grade to a display status. EE1/EE2/ME1 are STRONG,
// ME2 is AVERAGE, and AE1 or below is WEAK (AE1 must never show AVERAGE).
export function statusForGrade(subLevel?: string | null): 'STRONG' | 'AVERAGE' | 'WEAK' {
  const g = String(subLevel || '').trim().toUpperCase();
  if (g === 'EE1' || g === 'EE2' || g === 'ME1' || g === 'EE' || g === 'ME') return 'STRONG';
  if (g === 'ME2') return 'AVERAGE';
  if (g === 'AE1' || g === 'AE2' || g === 'BE1' || g === 'BE2' || g === 'AE' || g === 'BE') return 'WEAK';
  return 'AVERAGE';
}

// ── Grade band labels for a school level band ────────────────────────────────
export function gradeLabelsForBand(
  band: SchoolLevelBand,
  classData?: Parameters<typeof getSchoolLevelBand>[0],
): string[] {
  if (is844Curriculum(classData)) return ['A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'E'];
  if (band === 'primary') return ['EE', 'ME', 'AE', 'BE'];
  return ['EE1', 'EE2', 'ME1', 'ME2', 'AE1', 'AE2', 'BE1', 'BE2'];
}

// ── Canonical learning areas per curriculum level ────────────────────────────
// Returns the fixed, ordered learning areas for levels whose national
// curriculum defines a stable set (Junior School and Upper Primary). Returns an
// empty list for Lower Primary, Senior School, 8-4-4 and unknown levels so
// callers fall back to the learning areas actually present in the results.
export function getCanonicalLearningAreas(classData?: {
  curriculum?: Curriculum | string | null;
  grade_level?: number | string | null;
  level?: number | string | null;
  name?: string | null;
}): string[] {
  if (is844Curriculum(classData)) return [];
  const rawLevel = classData?.grade_level ?? classData?.level;
  const grade = typeof rawLevel === 'number'
    ? rawLevel
    : parseInt(String(rawLevel ?? '').replace(/[^0-9-]/g, ''), 10);

  const junior = [
    'English', 'Kiswahili', 'Mathematics', 'Integrated Science',
    'Pre-Technical Studies', 'Agriculture', 'Social Studies', 'CRE', 'Creative Arts',
  ];
  const upperPrimary = [
    'English', 'Kiswahili', 'Mathematics', 'Science and Technology',
    'Social Studies', 'CRE', 'Creative Arts',
  ];

  if (Number.isFinite(grade)) {
    if (grade >= 7 && grade <= 9) return junior;
    if (grade >= 4 && grade <= 6) return upperPrimary;
  }

  const name = String(classData?.name || '').toLowerCase();
  if (/junior|jss|grade\s*[789]/.test(name)) return junior;
  if (/grade\s*[4-6]/.test(name)) return upperPrimary;
  return [];
}
