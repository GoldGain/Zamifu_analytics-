-- Server-side VAPID key store for Zamifu Analytics web push.
-- The notification-center edge function uses the ANALYTICS_VAPID_PRIVATE_KEY
-- secret when it is a valid P-256 key. If that secret is missing or corrupted,
-- it falls back to this single-row store and creates a pair on first use, so a
-- bad environment value can never block subscriptions or bulk notifications.
-- RLS is enabled with no policies: only the service role can read the key.

create table if not exists public.push_vapid_keys (
  id integer primary key check (id = 1),
  public_key text not null,
  private_key text not null,
  created_at timestamptz not null default now()
);

alter table public.push_vapid_keys enable row level security;
revoke all on table public.push_vapid_keys from anon, authenticated;
grant select, insert, update, delete on table public.push_vapid_keys to service_role;

comment on table public.push_vapid_keys is
  'Single-row fallback VAPID key pair used by the notification-center edge function when the environment secret is invalid.';
