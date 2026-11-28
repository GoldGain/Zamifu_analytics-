-- Zamifu Analytics targeted messaging. This database is shared with Zamifu Learn.
-- Keep legacy notifications and push_subscriptions write paths/grants intact.

-- Legacy inbox reads and read-state changes are scoped to the recipient.
DROP POLICY IF EXISTS notifications_tenant_select ON public.notifications;
DROP POLICY IF EXISTS notifications_select ON public.notifications;
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS notifications_tenant_update ON public.notifications;
CREATE POLICY notifications_update_own ON public.notifications
  FOR UPDATE TO authenticated USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.targeted_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  school_id uuid REFERENCES public.schools(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_role text,
  target_group text NOT NULL DEFAULT 'individual',
  target_class_id uuid REFERENCES public.classes(id) ON DELETE SET NULL,
  title text NOT NULL DEFAULT '',
  message text NOT NULL,
  type text NOT NULL DEFAULT 'targeted_message',
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  action_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS targeted_notifications_recipient_created_idx
  ON public.targeted_notifications (target_user_id, created_at DESC);
ALTER TABLE public.targeted_notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS targeted_notifications_select_own ON public.targeted_notifications;
CREATE POLICY targeted_notifications_select_own ON public.targeted_notifications
  FOR SELECT TO authenticated USING (target_user_id = auth.uid());
DROP POLICY IF EXISTS targeted_notifications_update_own ON public.targeted_notifications;
CREATE POLICY targeted_notifications_update_own ON public.targeted_notifications
  FOR UPDATE TO authenticated USING (target_user_id = auth.uid())
  WITH CHECK (target_user_id = auth.uid());
REVOKE ALL ON public.targeted_notifications FROM anon, authenticated;
GRANT SELECT ON public.targeted_notifications TO authenticated;
GRANT UPDATE (is_read, read_at) ON public.targeted_notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.targeted_notifications TO service_role;

-- Keep Analytics subscriptions separate from the shared legacy push_subscriptions table.
CREATE TABLE IF NOT EXISTS public.targeted_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  subscription jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS targeted_push_subscriptions_user_idx
  ON public.targeted_push_subscriptions (user_id);
ALTER TABLE public.targeted_push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS targeted_push_subscriptions_select_own ON public.targeted_push_subscriptions;
CREATE POLICY targeted_push_subscriptions_select_own ON public.targeted_push_subscriptions
  FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.targeted_push_subscriptions FROM anon, authenticated;
GRANT SELECT ON public.targeted_push_subscriptions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.targeted_push_subscriptions TO service_role;
