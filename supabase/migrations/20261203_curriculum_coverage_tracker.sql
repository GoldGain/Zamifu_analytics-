-- Smart Curriculum (Syllabus) Coverage Tracker
-- School-specific week mappings are intentionally separate from the KICD hierarchy.

CREATE TABLE IF NOT EXISTS public.curriculum_tracker_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  curriculum_sub_strand_id uuid NOT NULL REFERENCES public.curriculum_sub_strands(id) ON DELETE CASCADE,
  term_id uuid NOT NULL REFERENCES public.terms(id) ON DELETE CASCADE,
  term public.term_type NOT NULL,
  target_week integer NOT NULL CHECK (target_week BETWEEN 1 AND 20),
  lessons_allocated integer CHECK (lessons_allocated IS NULL OR lessons_allocated > 0),
  source_url text,
  is_manual boolean NOT NULL DEFAULT false,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, class_id, subject_id, curriculum_sub_strand_id, term_id)
);

CREATE TABLE IF NOT EXISTS public.curriculum_coverage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.curriculum_tracker_plans(id) ON DELETE CASCADE,
  teacher_id uuid NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  curriculum_sub_strand_id uuid NOT NULL REFERENCES public.curriculum_sub_strands(id) ON DELETE CASCADE,
  term_id uuid NOT NULL REFERENCES public.terms(id) ON DELETE CASCADE,
  date_taught date,
  notes text,
  marked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_id, teacher_id),
  CHECK (date_taught IS NULL OR marked_at IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.curriculum_warning_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  teacher_id uuid NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  term_id uuid NOT NULL REFERENCES public.terms(id) ON DELETE CASCADE,
  overdue_count integer NOT NULL CHECK (overdue_count >= 0),
  weeks_behind integer NOT NULL CHECK (weeks_behind >= 0),
  channel text NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app','sms','email')),
  sent_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_curriculum_tracker_plans_school_term
  ON public.curriculum_tracker_plans(school_id, term_id, class_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_curriculum_tracker_plans_target_week
  ON public.curriculum_tracker_plans(school_id, term_id, target_week);
CREATE INDEX IF NOT EXISTS idx_curriculum_coverage_school_term
  ON public.curriculum_coverage(school_id, term_id, teacher_id);
CREATE INDEX IF NOT EXISTS idx_curriculum_coverage_plan
  ON public.curriculum_coverage(plan_id, teacher_id);
CREATE INDEX IF NOT EXISTS idx_curriculum_warning_alerts_teacher_term
  ON public.curriculum_warning_alerts(teacher_id, term_id, sent_at DESC);

CREATE OR REPLACE FUNCTION public.touch_curriculum_tracker_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS curriculum_tracker_plans_updated_at ON public.curriculum_tracker_plans;
CREATE TRIGGER curriculum_tracker_plans_updated_at
  BEFORE UPDATE ON public.curriculum_tracker_plans
  FOR EACH ROW EXECUTE FUNCTION public.touch_curriculum_tracker_updated_at();

DROP TRIGGER IF EXISTS curriculum_coverage_updated_at ON public.curriculum_coverage;
CREATE TRIGGER curriculum_coverage_updated_at
  BEFORE UPDATE ON public.curriculum_coverage
  FOR EACH ROW EXECUTE FUNCTION public.touch_curriculum_tracker_updated_at();

ALTER TABLE public.curriculum_tracker_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_coverage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_warning_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS curriculum_tracker_plans_select ON public.curriculum_tracker_plans;
CREATE POLICY curriculum_tracker_plans_select ON public.curriculum_tracker_plans
  FOR SELECT TO public USING (can_access_school(school_id));
DROP POLICY IF EXISTS curriculum_tracker_plans_admin_write ON public.curriculum_tracker_plans;
CREATE POLICY curriculum_tracker_plans_admin_write ON public.curriculum_tracker_plans
  FOR ALL TO public USING (auth_user_role() IN ('school_admin'::user_role, 'super_admin'::user_role) AND school_id = auth_school_id())
  WITH CHECK (auth_user_role() IN ('school_admin'::user_role, 'super_admin'::user_role) AND school_id = auth_school_id());

DROP POLICY IF EXISTS curriculum_coverage_select ON public.curriculum_coverage;
CREATE POLICY curriculum_coverage_select ON public.curriculum_coverage
  FOR SELECT TO public USING (
    can_access_school(school_id)
    AND (
      auth_user_role() IN ('school_admin'::user_role, 'super_admin'::user_role)
      OR EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_id AND t.profile_id = auth.uid())
    )
  );
DROP POLICY IF EXISTS curriculum_coverage_teacher_insert ON public.curriculum_coverage;
CREATE POLICY curriculum_coverage_teacher_insert ON public.curriculum_coverage
  FOR INSERT TO public WITH CHECK (
    can_access_school(school_id)
    AND EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_id AND t.profile_id = auth.uid() AND t.school_id = school_id)
  );
DROP POLICY IF EXISTS curriculum_coverage_teacher_update ON public.curriculum_coverage;
CREATE POLICY curriculum_coverage_teacher_update ON public.curriculum_coverage
  FOR UPDATE TO public USING (
    EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_id AND t.profile_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_id AND t.profile_id = auth.uid() AND t.school_id = school_id)
  );
DROP POLICY IF EXISTS curriculum_coverage_admin_write ON public.curriculum_coverage;
CREATE POLICY curriculum_coverage_admin_write ON public.curriculum_coverage
  FOR ALL TO public USING (auth_user_role() IN ('school_admin'::user_role, 'super_admin'::user_role) AND school_id = auth_school_id())
  WITH CHECK (auth_user_role() IN ('school_admin'::user_role, 'super_admin'::user_role) AND school_id = auth_school_id());

DROP POLICY IF EXISTS curriculum_warning_alerts_select ON public.curriculum_warning_alerts;
CREATE POLICY curriculum_warning_alerts_select ON public.curriculum_warning_alerts
  FOR SELECT TO public USING (can_access_school(school_id));
DROP POLICY IF EXISTS curriculum_warning_alerts_admin_write ON public.curriculum_warning_alerts;
CREATE POLICY curriculum_warning_alerts_admin_write ON public.curriculum_warning_alerts
  FOR INSERT TO public WITH CHECK (auth_user_role() IN ('school_admin'::user_role, 'super_admin'::user_role) AND school_id = auth_school_id());

COMMENT ON TABLE public.curriculum_tracker_plans IS 'School-specific term/week mapping of the shared KICD curriculum hierarchy.';
COMMENT ON TABLE public.curriculum_coverage IS 'Teacher audit record for whether a mapped curriculum sub-strand was taught.';
COMMENT ON COLUMN public.curriculum_tracker_plans.target_week IS 'Week number within the linked term; school-specific because KICD does not publish one universal calendar.';
