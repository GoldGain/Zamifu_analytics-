BEGIN;

-- Some Supabase projects grant new tables to authenticated by default. Clear
-- both relation- and column-level grants before restoring the least privilege
-- required by the RLS policies below.
REVOKE ALL ON TABLE public.school_finances FROM PUBLIC, anon, authenticated;
REVOKE ALL (
  id, school_id, type, category, description, amount, date,
  payment_method, created_by, created_at
) ON TABLE public.school_finances FROM authenticated;

GRANT SELECT, DELETE ON TABLE public.school_finances TO authenticated;
GRANT INSERT (school_id, type, category, description, amount, date, payment_method, created_by)
  ON TABLE public.school_finances TO authenticated;
GRANT UPDATE (type, category, description, amount, date, payment_method)
  ON TABLE public.school_finances TO authenticated;

COMMIT;
