-- Notification « Reçu de paiement à valider » : ouvre l'onglet Abonnements sur le bon riad
create or replace function private.notify_subscription()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_name text := (select name from properties where id = new.property_id);
begin
  if new.proof_uploaded_at is not null and new.proof_uploaded_at is distinct from old.proof_uploaded_at then
    perform private.notify_admins('payment_proof', jsonb_build_object('property', v_name, 'reference', new.payment_reference, 'amount', new.amount_mad),
                                  '/admin?tab=subscriptions&property=' || new.property_id);
  end if;
  if new.plan = 'pro' and new.status = 'active' and (old.status is distinct from 'active' or old.plan is distinct from 'pro'
     or new.current_period_end is distinct from old.current_period_end) then
    perform private.notify_property(new.property_id, 'pro_activated', jsonb_build_object('until', new.current_period_end), '/settings?tab=subscription', 'owners');
  end if;
  return new;
end $$;

update public.notifications n set link = '/admin?tab=subscriptions&property=' || p.id
from public.properties p
where n.type = 'payment_proof' and p.name = n.data->>'property' and n.link not like '%property=%';
