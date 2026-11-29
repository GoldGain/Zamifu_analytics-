-- Repair referral registration: avoid PL/pgSQL ambiguity between schools.owner_id
-- and a local variable that used the same identifier. Existing referrals are untouched.
create or replace function public.redeem_referral_code(p_code text, p_school_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_referrer_id uuid;
  v_referrer_school_id uuid;
  v_referred_school_id uuid;
  v_school_owner_id uuid;
begin
  if p_code is null or length(trim(p_code)) < 4 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_code');
  end if;

  select p.id, p.school_id
    into v_referrer_id, v_referrer_school_id
    from public.profiles as p
   where upper(trim(p.referral_code)) = upper(trim(p_code))
   limit 1;

  if v_referrer_id is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown_code');
  end if;

  select s.id, s.owner_id
    into v_referred_school_id, v_school_owner_id
    from public.schools as s
   where upper(trim(s.code)) = upper(trim(p_school_code))
   limit 1;

  if v_referred_school_id is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown_school');
  end if;

  if v_referrer_school_id = v_referred_school_id
     or v_school_owner_id = v_referrer_id then
    return jsonb_build_object('ok', false, 'reason', 'self_referral');
  end if;

  insert into public.referrals (referrer_id, referred_school_id, referral_code)
  values (v_referrer_id, v_referred_school_id, upper(trim(p_code)))
  on conflict (referred_school_id) do nothing;

  -- A prior attribution is deliberately never overwritten; report success for retries.
  return jsonb_build_object('ok', true);
exception when others then
  -- Keep SQL internals private while allowing the signup flow to detect and report failure.
  return jsonb_build_object('ok', false, 'reason', 'referral_record_failed');
end
$function$;
