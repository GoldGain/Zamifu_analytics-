-- Cover app labels whose official KICD curriculum subject names differ.
WITH assignment_keys AS (
  SELECT DISTINCT a.school_id, a.class_id, a.subject_id
  FROM public.teacher_subject_assignments a
  WHERE a.is_active = true
), normalized_assignments AS (
  SELECT k.school_id, k.class_id, k.subject_id, c.grade_level, c.level, lower(trim(sub.name)) AS app_subject_name
  FROM assignment_keys k
  JOIN public.classes c ON c.id = k.class_id
  JOIN public.subjects sub ON sub.id = k.subject_id
), ordered_sub_strands AS (
  SELECT n.school_id, n.class_id, n.subject_id, t.id AS term_id, t.name AS term_name, css.id AS curriculum_sub_strand_id,
    row_number() OVER (PARTITION BY n.school_id, n.class_id, n.subject_id, t.id ORDER BY COALESCE(s.strand_order, 0), COALESCE(css.sub_strand_order, 0), css.id) - 1 AS zero_index,
    count(*) OVER (PARTITION BY n.school_id, n.class_id, n.subject_id, t.id) AS sub_strand_count,
    GREATEST(1, CEIL(((t.end_date - t.start_date) + 1) / 7.0))::integer AS term_weeks
  FROM normalized_assignments n
  JOIN public.terms t ON t.school_id = n.school_id
  JOIN public.curriculum_grades cg ON cg.grade_number = COALESCE(NULLIF(n.grade_level, 0), NULLIF(n.level, 0))
  JOIN public.curriculum_subjects cs ON cs.grade_id = cg.id AND lower(trim(cs.subject_name)) = CASE
    WHEN n.app_subject_name = 'cre' THEN 'christian religious education'
    WHEN n.app_subject_name = 'agriculture' AND COALESCE(NULLIF(n.grade_level, 0), NULLIF(n.level, 0)) >= 7 THEN 'agriculture and nutrition'
    WHEN n.app_subject_name = 'agriculture' THEN 'agriculture & nutrition'
    WHEN n.app_subject_name = 'creative arts' AND COALESCE(NULLIF(n.grade_level, 0), NULLIF(n.level, 0)) >= 7 THEN 'creative arts and sports'
    WHEN n.app_subject_name = 'english' AND COALESCE(NULLIF(n.grade_level, 0), NULLIF(n.level, 0)) = 6 THEN 'english activities'
    WHEN n.app_subject_name = 'kiswahili' AND COALESCE(NULLIF(n.grade_level, 0), NULLIF(n.level, 0)) = 6 THEN 'kiswahili activities'
    WHEN n.app_subject_name = 'integrated science' AND COALESCE(NULLIF(n.grade_level, 0), NULLIF(n.level, 0)) = 6 THEN 'science & technology'
    ELSE n.app_subject_name
  END
  JOIN public.curriculum_strands s ON s.subject_id = cs.id AND s.is_current = true
  JOIN public.curriculum_sub_strands css ON css.strand_id = s.id AND COALESCE(css.is_current, true) = true
)
INSERT INTO public.curriculum_tracker_plans (school_id, class_id, subject_id, curriculum_sub_strand_id, term_id, term, target_week, lessons_allocated, source_url, is_manual, notes)
SELECT school_id, class_id, subject_id, curriculum_sub_strand_id, term_id, term_name::public.term_type,
  LEAST(20, GREATEST(1, (1 + FLOOR((zero_index * term_weeks)::numeric / NULLIF(sub_strand_count, 0)))::integer)),
  NULL, 'https://kicd.ac.ke/cbc-materials/curriculum-designs/regular-curriculum-designs/', true,
  'Generated baseline using the official curriculum subject alias; administrators can adjust individual target weeks for school pacing.'
FROM ordered_sub_strands
ON CONFLICT (school_id, class_id, subject_id, curriculum_sub_strand_id, term_id) DO NOTHING;
