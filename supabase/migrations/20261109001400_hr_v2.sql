-- RH v2 : fiche salarié complète, contrat, jour de repos, panier repas, absences détaillées,
-- ajustements de paie mensuels, jours fériés par riad

create type public.contract_type as enum ('cdi', 'cdd', 'seasonal', 'internship', 'other');

alter table public.staff
  add column first_name text,
  add column last_name text,
  add column address text,
  add column email text,
  add column birth_date date,
  add column cin text,
  add column contract_type public.contract_type not null default 'cdi',
  add column contract_end date,          -- fin de CDD / saisonnier / stage
  add column trial_end date,             -- fin de période d'essai
  add column rest_day smallint not null default 0 check (rest_day between 0 and 6), -- 0 = dimanche … 6 = samedi
  add column meal_allowance_mad numeric(10,2) not null default 0 check (meal_allowance_mad >= 0),
  add column meal_included boolean not null default true,
  add column notes text;

-- monthly_salary_mad = salaire de base NET mensuel (déjà existant)
update public.staff set first_name = split_part(full_name, ' ', 1),
                        last_name = nullif(substr(full_name, length(split_part(full_name, ' ', 1)) + 2), '')
where first_name is null;

-- Nouveaux types d'absence : congé spécial payé (mariage, naissance, décès…) et absence injustifiée
alter type public.leave_kind add value if not exists 'special';
alter type public.leave_kind add value if not exists 'unjustified';

-- Ajustement manuel du net à verser (prime, avance à déduire, rattrapage…)
create table public.payroll_adjustments (
  staff_id uuid not null references public.staff(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  amount_mad numeric(10,2) not null,
  note text,
  updated_at timestamptz not null default now(),
  primary key (staff_id, month)
);
alter table public.payroll_adjustments enable row level security;
create policy "owners all payroll adjustments" on public.payroll_adjustments
  for all using (exists (select 1 from public.staff s where s.id = staff_id and private.is_owner(s.property_id)))
  with check (exists (select 1 from public.staff s where s.id = staff_id and private.is_owner(s.property_id)));

-- Jours fériés par riad (les fêtes religieuses sont prévisionnelles et ajustables)
create table public.holidays (
  property_id uuid not null references public.properties(id) on delete cascade,
  date date not null,
  name text not null,
  religious boolean not null default false,
  primary key (property_id, date)
);
alter table public.holidays enable row level security;
create policy "members read holidays" on public.holidays
  for select using (private.is_member(property_id));
create policy "owners write holidays" on public.holidays
  for all using (private.is_owner(property_id)) with check (private.is_owner(property_id));
