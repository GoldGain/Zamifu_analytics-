-- Private, server-verified staff attendance evidence. Existing clock-out/write
-- functions are deliberately untouched. Deploy attendance-security with --no-verify-jwt.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS attendance_security_mode text NOT NULL DEFAULT 'face';
ALTER TABLE public.schools DROP CONSTRAINT IF EXISTS schools_attendance_security_mode_check;
ALTER TABLE public.schools ADD CONSTRAINT schools_attendance_security_mode_check
  CHECK (attendance_security_mode IN ('face', 'signature', 'both'));

-- Unlike the legacy is_school_admin_of helper, platform/reseller admins are NOT
-- school admins for biometric access or security-mode changes.
CREATE OR REPLACE FUNCTION public.is_attendance_security_admin(p_school_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p JOIN public.schools s ON s.id = p.school_id
    WHERE p.id = auth.uid() AND p.school_id = p_school_id
      AND p.role = 'school_admin' AND p.is_active IS TRUE AND s.status = 'active'
  );
$$;
REVOKE ALL ON FUNCTION public.is_attendance_security_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_attendance_security_admin(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.protect_attendance_security_mode()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.attendance_security_mode IS DISTINCT FROM OLD.attendance_security_mode
     AND coalesce(auth.role(), '') <> 'service_role'
     AND NOT public.is_attendance_security_admin(OLD.id) THEN
    RAISE EXCEPTION 'STAFF_ATTENDANCE:NOT_SECURITY_ADMIN';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS schools_protect_attendance_security_mode ON public.schools;
CREATE TRIGGER schools_protect_attendance_security_mode
  BEFORE UPDATE OF attendance_security_mode ON public.schools
  FOR EACH ROW EXECUTE FUNCTION public.protect_attendance_security_mode();

CREATE TABLE public.staff_attendance_enrollments (
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  consent_version text NOT NULL,
  consent_text text NOT NULL,
  consented_at timestamptz NOT NULL DEFAULT now(),
  face_path text,
  face_enrolled_at timestamptz,
  face_expires_at timestamptz,
  signature_path text,
  signature_template jsonb,
  signature_hash text,
  last_signature_hash text,
  signature_enrolled_at timestamptz,
  signature_expires_at timestamptz,
  PRIMARY KEY (school_id, user_id),
  CHECK ((face_path IS NULL AND face_enrolled_at IS NULL AND face_expires_at IS NULL)
      OR (face_path IS NOT NULL AND face_enrolled_at IS NOT NULL AND face_expires_at = face_enrolled_at + interval '90 days')),
  CHECK ((signature_template IS NULL AND signature_path IS NULL AND signature_hash IS NULL AND signature_enrolled_at IS NULL AND signature_expires_at IS NULL)
      OR (signature_template IS NOT NULL AND signature_path IS NOT NULL AND signature_hash IS NOT NULL AND signature_enrolled_at IS NOT NULL AND signature_expires_at = signature_enrolled_at + interval '90 days'))
);
CREATE INDEX staff_attendance_enrollments_face_expiry_idx ON public.staff_attendance_enrollments(face_expires_at) WHERE face_path IS NOT NULL;
CREATE INDEX staff_attendance_enrollments_signature_expiry_idx ON public.staff_attendance_enrollments(signature_expires_at) WHERE signature_template IS NOT NULL;

-- Intentionally no cascade FK: retain the non-biometric consent audit even if a
-- profile/school is removed. IDs are audit references, not public access paths.
CREATE TABLE public.staff_attendance_consent_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  user_id uuid NOT NULL,
  consent_version text NOT NULL,
  consent_text text NOT NULL,
  consented_at timestamptz NOT NULL DEFAULT now(),
  modalities text[] NOT NULL
);

-- No attendance FK: evidence must exist BEFORE the USER-JWT attendance insert.
-- A separate attendance DELETE trigger removes it, with file refs queued first.
CREATE TABLE public.staff_attendance_evidence (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('face', 'signature', 'both')),
  selfie_path text,
  signature_path text,
  signature_score double precision CHECK (signature_score IS NULL OR (signature_score >= 0 AND signature_score <= 1)),
  face_enrolled_at timestamptz,
  signature_enrolled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (mode NOT IN ('face','both') OR selfie_path IS NOT NULL),
  CHECK (mode NOT IN ('signature','both') OR (signature_path IS NOT NULL AND signature_score >= 0.78 AND signature_score IS NOT NULL))
);
CREATE INDEX staff_attendance_evidence_expiry_idx ON public.staff_attendance_evidence(created_at);
CREATE INDEX staff_attendance_evidence_school_idx ON public.staff_attendance_evidence(school_id, id);

-- This doubles as an upload journal: register a new UUID path BEFORE upload;
-- clear it after commit. A crash at any point is recoverable without SQL deletes
-- against storage.objects. Do not FK this queue to a school/profile.
CREATE TABLE public.staff_attendance_deletion_queue (
  path text PRIMARY KEY,
  reason text NOT NULL DEFAULT 'orphan_upload',
  created_at timestamptz NOT NULL DEFAULT now(),
  not_before timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
  attempts integer NOT NULL DEFAULT 0
);
CREATE INDEX staff_attendance_deletion_queue_due_idx ON public.staff_attendance_deletion_queue(not_before);

CREATE TABLE public.staff_attendance_retention_config (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  cleanup_token text NOT NULL DEFAULT (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  project_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (project_url IS NULL OR project_url ~ '^https://[a-z0-9-]+\.supabase\.co$')
);
INSERT INTO public.staff_attendance_retention_config(id) VALUES (true) ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['staff_attendance_enrollments','staff_attendance_consent_audit','staff_attendance_evidence','staff_attendance_deletion_queue','staff_attendance_retention_config'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
  END LOOP;
END;
$$;
-- There are intentionally NO authenticated policies on any private table.

INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('staff-attendance-biometric', 'staff-attendance-biometric', false, 4194304, ARRAY['image/jpeg','image/svg+xml'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- A restrictive policy prevents pre-existing broad authenticated storage policies
-- from accidentally exposing this bucket. Service-role uploads/removals bypass RLS.
DROP POLICY IF EXISTS staff_attendance_biometric_private ON storage.objects;
CREATE POLICY staff_attendance_biometric_private ON storage.objects AS RESTRICTIVE
  FOR ALL TO anon, authenticated
  USING (bucket_id <> 'staff-attendance-biometric')
  WITH CHECK (bucket_id <> 'staff-attendance-biometric');

CREATE OR REPLACE FUNCTION public.queue_staff_attendance_file(p_path text, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF p_path IS NOT NULL THEN
    INSERT INTO public.staff_attendance_deletion_queue(path, reason, not_before)
      VALUES (p_path, p_reason, now())
    ON CONFLICT (path) DO UPDATE SET reason = EXCLUDED.reason, not_before = least(staff_attendance_deletion_queue.not_before, EXCLUDED.not_before);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_staff_attendance_file(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_staff_attendance_file(text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.staff_attendance_private_file_queue()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'staff_attendance_evidence' THEN
    PERFORM public.queue_staff_attendance_file(OLD.selfie_path, 'evidence_delete');
    PERFORM public.queue_staff_attendance_file(OLD.signature_path, 'evidence_delete');
  ELSE
    IF TG_OP = 'DELETE' THEN
      PERFORM public.queue_staff_attendance_file(OLD.face_path, 'enrollment_delete');
      PERFORM public.queue_staff_attendance_file(OLD.signature_path, 'enrollment_delete');
    ELSE
      IF OLD.face_path IS DISTINCT FROM NEW.face_path THEN
        PERFORM public.queue_staff_attendance_file(OLD.face_path, 'enrollment_replace');
      ELSE
        -- Ordinary signature use/consent updates must not renew face enrollment.
        NEW.face_enrolled_at := OLD.face_enrolled_at;
        NEW.face_expires_at := OLD.face_expires_at;
      END IF;
      IF OLD.signature_path IS DISTINCT FROM NEW.signature_path THEN
        PERFORM public.queue_staff_attendance_file(OLD.signature_path, 'enrollment_replace');
      ELSE
        NEW.signature_enrolled_at := OLD.signature_enrolled_at;
        NEW.signature_expires_at := OLD.signature_expires_at;
      END IF;
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER staff_attendance_evidence_queue_files BEFORE DELETE ON public.staff_attendance_evidence
  FOR EACH ROW EXECUTE FUNCTION public.staff_attendance_private_file_queue();
CREATE TRIGGER staff_attendance_enrollments_queue_files BEFORE UPDATE OR DELETE ON public.staff_attendance_enrollments
  FOR EACH ROW EXECUTE FUNCTION public.staff_attendance_private_file_queue();

CREATE OR REPLACE FUNCTION public.staff_attendance_delete_evidence()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM public.staff_attendance_evidence WHERE id = OLD.id;
  RETURN OLD;
END;
$$;
CREATE TRIGGER staff_attendance_delete_evidence AFTER DELETE ON public.staff_attendance
  FOR EACH ROW EXECUTE FUNCTION public.staff_attendance_delete_evidence();

-- Enrollment mutations are serialized so partial-modality enrollment cannot
-- overwrite/extend the other modality or race with signature replay checks.
CREATE OR REPLACE FUNCTION public.staff_attendance_save_enrollment(
  p_school_id uuid, p_user_id uuid, p_face_path text DEFAULT NULL,
  p_signature_path text DEFAULT NULL, p_signature_template jsonb DEFAULT NULL,
  p_signature_hash text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_old public.staff_attendance_enrollments%ROWTYPE;
  v_text constant text := 'I consent to Zamifu Analytics storing my facial image and signature data for the sole purpose of staff attendance verification. This data will only be reviewed by authorized School Admins.';
  v_version constant text := 'staff-attendance-v1-2026-11-28';
  v_modalities text[] := '{}';
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  IF p_face_path IS NULL AND p_signature_path IS NULL THEN RAISE EXCEPTION 'No enrollment evidence'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p JOIN public.schools s ON s.id=p.school_id
    WHERE p.id=p_user_id AND p.school_id=p_school_id AND p.is_active IS TRUE
      AND p.role IN ('teacher','school_admin','bursar','store_keeper') AND s.status='active') THEN
    RAISE EXCEPTION 'STAFF_ATTENDANCE:INACTIVE_STAFF';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_school_id::text || p_user_id::text, 0));
  SELECT * INTO v_old FROM public.staff_attendance_enrollments WHERE school_id=p_school_id AND user_id=p_user_id FOR UPDATE;
  IF p_signature_path IS NOT NULL THEN
    IF p_signature_template IS NULL OR p_signature_hash IS NULL THEN RAISE EXCEPTION 'Invalid signature enrollment'; END IF;
    IF p_signature_hash = v_old.signature_hash OR p_signature_hash = v_old.last_signature_hash THEN
      RAISE EXCEPTION 'STAFF_ATTENDANCE:SIGNATURE_REPLAY';
    END IF;
    v_modalities := array_append(v_modalities, 'signature');
  END IF;
  IF p_face_path IS NOT NULL THEN v_modalities := array_append(v_modalities, 'face'); END IF;
  INSERT INTO public.staff_attendance_enrollments(
    school_id,user_id,consent_version,consent_text,consented_at,
    face_path,face_enrolled_at,face_expires_at,signature_path,signature_template,
    signature_hash,signature_enrolled_at,signature_expires_at
  ) VALUES (
    p_school_id,p_user_id,v_version,v_text,now(),
    p_face_path,CASE WHEN p_face_path IS NOT NULL THEN now() END,CASE WHEN p_face_path IS NOT NULL THEN now()+interval '90 days' END,
    p_signature_path,p_signature_template,p_signature_hash,
    CASE WHEN p_signature_path IS NOT NULL THEN now() END,CASE WHEN p_signature_path IS NOT NULL THEN now()+interval '90 days' END
  ) ON CONFLICT (school_id,user_id) DO UPDATE SET
    consent_version=v_version,consent_text=v_text,consented_at=now(),
    face_path=coalesce(p_face_path,staff_attendance_enrollments.face_path),
    face_enrolled_at=CASE WHEN p_face_path IS NOT NULL THEN now() ELSE staff_attendance_enrollments.face_enrolled_at END,
    face_expires_at=CASE WHEN p_face_path IS NOT NULL THEN now()+interval '90 days' ELSE staff_attendance_enrollments.face_expires_at END,
    signature_path=coalesce(p_signature_path,staff_attendance_enrollments.signature_path),
    signature_template=coalesce(p_signature_template,staff_attendance_enrollments.signature_template),
    signature_hash=coalesce(p_signature_hash,staff_attendance_enrollments.signature_hash),
    last_signature_hash=CASE WHEN p_signature_path IS NOT NULL THEN NULL ELSE staff_attendance_enrollments.last_signature_hash END,
    signature_enrolled_at=CASE WHEN p_signature_path IS NOT NULL THEN now() ELSE staff_attendance_enrollments.signature_enrolled_at END,
    signature_expires_at=CASE WHEN p_signature_path IS NOT NULL THEN now()+interval '90 days' ELSE staff_attendance_enrollments.signature_expires_at END;
  INSERT INTO public.staff_attendance_consent_audit(school_id,user_id,consent_version,consent_text,modalities)
    VALUES(p_school_id,p_user_id,v_version,v_text,v_modalities);
END;
$$;
REVOKE ALL ON FUNCTION public.staff_attendance_save_enrollment(uuid,uuid,text,text,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_attendance_save_enrollment(uuid,uuid,text,text,jsonb,text) TO service_role;

-- Only the server may attest a match. Locks also stop concurrent exact replay.
CREATE OR REPLACE FUNCTION public.staff_attendance_reserve_evidence(
  p_id uuid, p_school_id uuid, p_user_id uuid, p_mode text,
  p_selfie_path text DEFAULT NULL, p_signature_path text DEFAULT NULL,
  p_signature_score double precision DEFAULT NULL, p_signature_hash text DEFAULT NULL,
  p_enrolled_signature_hash text DEFAULT NULL, p_face_enrolled_at timestamptz DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_enrollment public.staff_attendance_enrollments%ROWTYPE; v_mode text;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  SELECT attendance_security_mode INTO v_mode FROM public.schools WHERE id=p_school_id AND status='active' AND staff_attendance_enabled IS TRUE FOR SHARE;
  IF v_mode IS NULL OR v_mode <> p_mode THEN RAISE EXCEPTION 'STAFF_ATTENDANCE:MODE_MISMATCH'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=p_user_id AND school_id=p_school_id AND is_active IS TRUE AND role IN ('teacher','school_admin','bursar','store_keeper')) THEN
    RAISE EXCEPTION 'STAFF_ATTENDANCE:INACTIVE_STAFF';
  END IF;
  SELECT * INTO v_enrollment FROM public.staff_attendance_enrollments WHERE school_id=p_school_id AND user_id=p_user_id FOR UPDATE;
  IF NOT FOUND OR v_enrollment.consented_at IS NULL OR v_enrollment.consent_version <> 'staff-attendance-v1-2026-11-28' THEN
    RAISE EXCEPTION 'STAFF_ATTENDANCE:CONSENT_REQUIRED';
  END IF;
  IF p_mode IN ('face','both') AND (p_selfie_path IS NULL OR v_enrollment.face_path IS NULL OR v_enrollment.face_expires_at <= now() OR p_face_enrolled_at IS DISTINCT FROM v_enrollment.face_enrolled_at) THEN
    RAISE EXCEPTION 'STAFF_ATTENDANCE:FACE_ENROLLMENT_REQUIRED';
  END IF;
  IF p_mode IN ('signature','both') THEN
    IF p_signature_path IS NULL OR p_signature_score IS NULL OR NOT (p_signature_score BETWEEN 0.78 AND 1)
      OR v_enrollment.signature_template IS NULL OR v_enrollment.signature_expires_at <= now()
      OR p_enrolled_signature_hash IS DISTINCT FROM v_enrollment.signature_hash OR p_signature_hash IS NULL THEN
      RAISE EXCEPTION 'STAFF_ATTENDANCE:SIGNATURE_ENROLLMENT_REQUIRED';
    END IF;
    IF p_signature_hash = v_enrollment.signature_hash OR p_signature_hash = v_enrollment.last_signature_hash THEN
      RAISE EXCEPTION 'STAFF_ATTENDANCE:SIGNATURE_REPLAY';
    END IF;
    UPDATE public.staff_attendance_enrollments SET last_signature_hash=p_signature_hash WHERE school_id=p_school_id AND user_id=p_user_id;
  END IF;
  INSERT INTO public.staff_attendance_evidence(id,school_id,user_id,mode,selfie_path,signature_path,signature_score,face_enrolled_at,signature_enrolled_at)
    VALUES(p_id,p_school_id,p_user_id,p_mode,p_selfie_path,p_signature_path,p_signature_score,v_enrollment.face_enrolled_at,v_enrollment.signature_enrolled_at);
END;
$$;
REVOKE ALL ON FUNCTION public.staff_attendance_reserve_evidence(uuid,uuid,uuid,text,text,text,double precision,text,text,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_attendance_reserve_evidence(uuid,uuid,uuid,text,text,text,double precision,text,text,timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.staff_attendance_security_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_mode text; v_e public.staff_attendance_evidence%ROWTYPE; v_n public.staff_attendance_enrollments%ROWTYPE;
BEGIN
  -- Preserve the existing audited Manual admin override and its authorization.
  IF NEW.method = 'Manual' THEN RETURN NEW; END IF;
  IF auth.uid() IS NULL OR NEW.user_id <> auth.uid() THEN RAISE EXCEPTION 'STAFF_ATTENDANCE:NOT_SELF'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=NEW.user_id AND school_id=NEW.school_id AND is_active IS TRUE AND role IN ('teacher','school_admin','bursar','store_keeper')) THEN
    RAISE EXCEPTION 'STAFF_ATTENDANCE:INACTIVE_STAFF';
  END IF;
  SELECT attendance_security_mode INTO v_mode FROM public.schools WHERE id=NEW.school_id AND status='active' AND staff_attendance_enabled IS TRUE FOR SHARE;
  IF v_mode IS NULL THEN RAISE EXCEPTION 'STAFF_ATTENDANCE:INACTIVE_SCHOOL'; END IF;
  SELECT * INTO v_e FROM public.staff_attendance_evidence WHERE id=NEW.id AND school_id=NEW.school_id AND user_id=NEW.user_id FOR SHARE;
  IF NOT FOUND OR v_e.created_at < now()-interval '2 minutes' OR v_e.created_at > now() OR v_e.mode <> v_mode THEN
    RAISE EXCEPTION 'STAFF_ATTENDANCE:VERIFIED_EVIDENCE_REQUIRED';
  END IF;
  SELECT * INTO v_n FROM public.staff_attendance_enrollments WHERE school_id=NEW.school_id AND user_id=NEW.user_id FOR SHARE;
  IF NOT FOUND OR v_n.consented_at IS NULL OR v_n.consent_version <> 'staff-attendance-v1-2026-11-28' THEN RAISE EXCEPTION 'STAFF_ATTENDANCE:CONSENT_REQUIRED'; END IF;
  IF v_mode IN ('face','both') AND (v_e.selfie_path IS NULL OR v_n.face_path IS NULL OR v_n.face_expires_at <= now() OR v_e.face_enrolled_at IS DISTINCT FROM v_n.face_enrolled_at) THEN
    RAISE EXCEPTION 'STAFF_ATTENDANCE:FACE_ENROLLMENT_REQUIRED';
  END IF;
  IF v_mode IN ('signature','both') AND (v_e.signature_path IS NULL OR v_e.signature_score IS NULL OR NOT (v_e.signature_score BETWEEN 0.78 AND 1) OR v_n.signature_template IS NULL OR v_n.signature_expires_at <= now() OR v_e.signature_enrolled_at IS DISTINCT FROM v_n.signature_enrolled_at) THEN
    RAISE EXCEPTION 'STAFF_ATTENDANCE:SIGNATURE_ENROLLMENT_REQUIRED';
  END IF;
  -- No client boolean/score can substitute for private service-created evidence.
  RETURN NEW;
END;
$$;
-- Alphabetically after staff_attendance_before_write; only INSERT, never UPDATE.
CREATE TRIGGER staff_attendance_security_guard BEFORE INSERT ON public.staff_attendance
  FOR EACH ROW EXECUTE FUNCTION public.staff_attendance_security_guard();

-- Delete buttons must call the edge. Cascades/service SQL deletes remain safe
-- because the evidence DELETE trigger persists paths in the independent queue.
DROP POLICY IF EXISTS staff_attendance_admin_delete ON public.staff_attendance;
REVOKE DELETE ON public.staff_attendance FROM authenticated, anon, PUBLIC;

-- Service-only bounded expiration stages. Clear vectors/reset enrollment after
-- expiry, while preserving consent audit and ALL historical attendance rows.
CREATE OR REPLACE FUNCTION public.staff_attendance_stage_expired(p_limit integer DEFAULT 100)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_faces integer; v_signatures integer; v_evidence integer; v_limit integer := greatest(1,least(p_limit,100));
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  WITH batch AS (SELECT school_id,user_id FROM public.staff_attendance_enrollments WHERE face_expires_at <= now() AND face_path IS NOT NULL ORDER BY face_expires_at LIMIT v_limit FOR UPDATE SKIP LOCKED)
  UPDATE public.staff_attendance_enrollments n SET face_path=NULL,face_enrolled_at=NULL,face_expires_at=NULL FROM batch b WHERE n.school_id=b.school_id AND n.user_id=b.user_id;
  GET DIAGNOSTICS v_faces = ROW_COUNT;
  WITH batch AS (SELECT school_id,user_id FROM public.staff_attendance_enrollments WHERE signature_expires_at <= now() AND signature_template IS NOT NULL ORDER BY signature_expires_at LIMIT v_limit FOR UPDATE SKIP LOCKED)
  UPDATE public.staff_attendance_enrollments n SET signature_path=NULL,signature_template=NULL,signature_hash=NULL,last_signature_hash=NULL,signature_enrolled_at=NULL,signature_expires_at=NULL FROM batch b WHERE n.school_id=b.school_id AND n.user_id=b.user_id;
  GET DIAGNOSTICS v_signatures = ROW_COUNT;
  -- Failed attempts with no attendance row become orphans after 15 minutes.
  WITH batch AS (SELECT e.id FROM public.staff_attendance_evidence e WHERE e.created_at <= now()-interval '90 days' OR (e.created_at < now()-interval '15 minutes' AND NOT EXISTS (SELECT 1 FROM public.staff_attendance a WHERE a.id=e.id)) ORDER BY e.created_at LIMIT v_limit FOR UPDATE SKIP LOCKED)
  DELETE FROM public.staff_attendance_evidence e USING batch b WHERE e.id=b.id;
  GET DIAGNOSTICS v_evidence = ROW_COUNT;
  RETURN jsonb_build_object('facesExpired',v_faces,'signaturesExpired',v_signatures,'evidenceExpired',v_evidence);
END;
$$;
REVOKE ALL ON FUNCTION public.staff_attendance_stage_expired(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_attendance_stage_expired(integer) TO service_role;

-- Protect live references if a process died after DB commit but before journal
-- clearing. Returned paths are unreferenced and leased for 5 minutes; failures
-- remain in the durable queue and are retried on the next cleanup invocation.
CREATE OR REPLACE FUNCTION public.staff_attendance_claim_deletions(p_limit integer DEFAULT 100)
RETURNS TABLE(path text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_limit integer := greatest(1,least(p_limit,100));
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  DELETE FROM public.staff_attendance_deletion_queue q WHERE q.path IN (
    SELECT d.path FROM public.staff_attendance_deletion_queue d WHERE d.not_before<=now()
      AND (EXISTS (SELECT 1 FROM public.staff_attendance_evidence e WHERE e.selfie_path=d.path OR e.signature_path=d.path)
        OR EXISTS (SELECT 1 FROM public.staff_attendance_enrollments n WHERE n.face_path=d.path OR n.signature_path=d.path))
    ORDER BY d.not_before LIMIT v_limit
  );
  RETURN QUERY WITH batch AS (
    SELECT q.path FROM public.staff_attendance_deletion_queue q WHERE q.not_before<=now()
      AND NOT EXISTS (SELECT 1 FROM public.staff_attendance_evidence e WHERE e.selfie_path=q.path OR e.signature_path=q.path)
      AND NOT EXISTS (SELECT 1 FROM public.staff_attendance_enrollments n WHERE n.face_path=q.path OR n.signature_path=q.path)
    ORDER BY q.not_before LIMIT v_limit FOR UPDATE SKIP LOCKED
  ) UPDATE public.staff_attendance_deletion_queue q SET not_before=now()+interval '5 minutes',attempts=attempts+1
    FROM batch b WHERE q.path=b.path RETURNING q.path;
END;
$$;
REVOKE ALL ON FUNCTION public.staff_attendance_claim_deletions(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_attendance_claim_deletions(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.staff_attendance_schedule_cleanup()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c public.staff_attendance_retention_config%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.staff_attendance_retention_config WHERE id=true;
  IF c.project_url IS NULL THEN RAISE EXCEPTION 'Cleanup URL not configured'; END IF;
  PERFORM net.http_post(
    url := c.project_url || '/functions/v1/attendance-security',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || c.cleanup_token),
    body := '{"action":"cleanup"}'::jsonb, timeout_milliseconds := 60000);
END;
$$;
REVOKE ALL ON FUNCTION public.staff_attendance_schedule_cleanup() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_attendance_schedule_cleanup() TO service_role;

COMMIT;

-- OPTIONAL PARENT-OWNED CRON SETUP (not scheduled automatically by migration):
-- 1. As database owner/service_role, set ONLY the project URL, never print token:
--    UPDATE public.staff_attendance_retention_config
--      SET project_url='https://<project-ref>.supabase.co' WHERE id=true;
-- 2. Activate the secure dispatcher with the parent-owned hourly job:
--    SELECT cron.schedule('staff-attendance-retention', '15 * * * *',
--      'SELECT public.staff_attendance_schedule_cleanup()');
-- Tokens and net request headers must not be exposed in deployment/report logs.
