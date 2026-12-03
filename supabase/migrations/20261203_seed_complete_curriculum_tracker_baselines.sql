-- Seed a complete school-specific baseline without overwriting existing manual mappings.
WITH assignment_keys AS (
  SELECT DISTINCT a.school_id, a.class_id, a.subject_id
  FROM public.teacher_subject_assignments a
  WHERE a.is_active = true
), ordered_sub_strands AS (
  SELECT k.school_id, k.class_id, k.subject_id, t.id AS term_id, t.name AS term_name,
    css.id AS curriculum_sub_strand_id,
    row_number() OVER (PARTITION BY k.school_id, k.class_id, k.subject_id, t.id ORDER BY COALESCE(s.strand_order, 0), COALESCE(css.sub_strand_order, 0), css.id) - 1 AS zero_index,
    count(*) OVER (PARTITION BY k.school_id, k.class_id, k.subject_id, t.id) AS sub_strand_count,
    GREATEST(1, CEIL(((t.end_date - t.start_date) + 1) / 7.0))::integer AS term_weeks
  FROM assignment_keys k
  JOIN public.classes c ON c.id = k.class_id
  JOIN public.subjects sub ON sub.id = k.subject_id
  JOIN public.terms t ON t.school_id = k.school_id
  JOIN public.curriculum_grades cg ON cg.grade_number = COALESCE(NULLIF(c.grade_level, 0), NULLIF(c.level, 0))
  JOIN public.curriculum_subjects cs ON cs.grade_id = cg.id AND lower(trim(cs.subject_name)) = lower(trim(sub.name))
  JOIN public.curriculum_strands s ON s.subject_id = cs.id AND s.is_current = true
  JOIN public.curriculum_sub_strands css ON css.strand_id = s.id AND COALESCE(css.is_current, true) = true
)
INSERT INTO public.curriculum_tracker_plans (school_id, class_id, subject_id, curriculum_sub_strand_id, term_id, term, target_week, lessons_allocated, source_url, is_manual, notes)
SELECT school_id, class_id, subject_id, curriculum_sub_strand_id, term_id, term_name::public.term_type,
  LEAST(20, GREATEST(1, (1 + FLOOR((zero_index * term_weeks)::numeric / NULLIF(sub_strand_count, 0)))::integer)),
  NULL, 'https://kicd.ac.ke/cbc-materials/curriculum-designs/regular-curriculum-designs/', true,
  'Generated baseline across the linked school term; administrators can adjust individual target weeks for holidays, examinations, lesson frequency, and school pacing.'
FROM ordered_sub_strands
ON CONFLICT (school_id, class_id, subject_id, curriculum_sub_strand_id, term_id) DO NOTHING;
