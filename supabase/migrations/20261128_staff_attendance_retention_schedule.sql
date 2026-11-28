-- Hosted Supabase project URL is public; the cleanup secret stays server-only.
-- Run after the attendance-security Edge Function has been deployed.
UPDATE public.staff_attendance_retention_config
SET project_url = 'https://naihzzlszvrkxrxogsuz.supabase.co'
WHERE id = true;

-- cron.schedule updates the existing named job if already scheduled.
SELECT cron.schedule(
  'staff-attendance-retention',
  '15 * * * *',
  'SELECT public.staff_attendance_schedule_cleanup()'
);

-- The dispatcher uses its private random cleanup credential. No service-role
-- credential is stored in cron.job. Cleanup uses Storage.remove, retains ordinary
-- attendance history, and expires enrollment/templates/evidence after 90 days.
