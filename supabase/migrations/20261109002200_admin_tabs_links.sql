-- Notifications admin : ouvrir directement le bon onglet de l'Administration
create or replace function private.notify_support()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform private.notify_admins('support_new', jsonb_build_object('subject', new.subject, 'email', new.user_email), '/admin?tab=support');
  elsif new.admin_reply is not null and new.admin_reply is distinct from old.admin_reply then
    perform private.notify_user(new.user_id, new.property_id, 'support_reply', jsonb_build_object('subject', new.subject), '/support');
  end if;
  return new;
end $$;

create or replace function private.on_support_message()
returns trigger language plpgsql security definer set search_path = public
as $$
declare r support_requests;
begin
  select * into r from support_requests where id = new.request_id;
  if new.is_admin then
    update support_requests set status = 'answered', admin_reply = new.body where id = r.id;
  else
    update support_requests set status = 'open' where id = r.id;
    perform private.notify_admins('support_new', jsonb_build_object('subject', r.subject, 'email', r.user_email), '/admin?tab=support');
  end if;
  return new;
end $$;

create or replace function private.notify_subscription()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_name text := (select name from properties where id = new.property_id);
begin
  if new.proof_uploaded_at is not null and new.proof_uploaded_at is distinct from old.proof_uploaded_at then
    perform private.notify_admins('payment_proof', jsonb_build_object('property', v_name, 'reference', new.payment_reference, 'amount', new.amount_mad), '/admin?tab=subscriptions');
  end if;
  if new.plan = 'pro' and new.status = 'active' and (old.status is distinct from 'active' or old.plan is distinct from 'pro'
     or new.current_period_end is distinct from old.current_period_end) then
    perform private.notify_property(new.property_id, 'pro_activated', jsonb_build_object('until', new.current_period_end), '/settings?tab=subscription', 'owners');
  end if;
  return new;
end $$;

update public.notifications set link = '/admin?tab=support' where type = 'support_new' and link = '/admin';
update public.notifications set link = '/admin?tab=subscriptions' where type = 'payment_proof' and link = '/admin';
