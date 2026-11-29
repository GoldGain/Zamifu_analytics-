BEGIN;

CREATE TABLE IF NOT EXISTS public.school_finances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('income', 'expenditure')),
  category text NOT NULL CHECK (length(btrim(category)) > 0),
  description text NOT NULL CHECK (length(btrim(description)) > 0),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  date date NOT NULL DEFAULT CURRENT_DATE,
  payment_method text NOT NULL DEFAULT 'cash'
    CHECK (payment_method IN ('cash', 'mpesa', 'bank', 'cheque', 'other')),
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS school_finances_school_date_idx
  ON public.school_finances (school_id, date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS school_finances_school_type_date_idx
  ON public.school_finances (school_id, type, date DESC);

ALTER TABLE public.school_finances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_finances FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS school_finances_select_school_roles ON public.school_finances;
CREATE POLICY school_finances_select_school_roles
  ON public.school_finances FOR SELECT TO authenticated
  USING (
    school_id = public.current_profile_school_id()
    AND public.current_profile_role()::text IN ('bursar', 'school_admin')
  );

DROP POLICY IF EXISTS school_finances_insert_bursar ON public.school_finances;
CREATE POLICY school_finances_insert_bursar
  ON public.school_finances FOR INSERT TO authenticated
  WITH CHECK (
    school_id = public.current_profile_school_id()
    AND public.current_profile_role()::text = 'bursar'
    AND created_by = auth.uid()
  );

DROP POLICY IF EXISTS school_finances_update_bursar ON public.school_finances;
CREATE POLICY school_finances_update_bursar
  ON public.school_finances FOR UPDATE TO authenticated
  USING (
    school_id = public.current_profile_school_id()
    AND public.current_profile_role()::text = 'bursar'
  )
  WITH CHECK (
    school_id = public.current_profile_school_id()
    AND public.current_profile_role()::text = 'bursar'
  );

DROP POLICY IF EXISTS school_finances_delete_bursar ON public.school_finances;
CREATE POLICY school_finances_delete_bursar
  ON public.school_finances FOR DELETE TO authenticated
  USING (
    school_id = public.current_profile_school_id()
    AND public.current_profile_role()::text = 'bursar'
  );

REVOKE ALL ON TABLE public.school_finances FROM PUBLIC, anon;
GRANT SELECT, DELETE ON TABLE public.school_finances TO authenticated;
GRANT INSERT (school_id, type, category, description, amount, date, payment_method, created_by)
  ON TABLE public.school_finances TO authenticated;
-- Column-level update privileges make id, school_id, created_by, and created_at immutable to clients.
GRANT UPDATE (type, category, description, amount, date, payment_method)
  ON TABLE public.school_finances TO authenticated;

COMMIT;
