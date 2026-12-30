-- What was read off each bank slip, one row per document, for reconciliation.
-- bank_deposits.slip_verification keeps the verdict; this keeps the facts.
create table if not exists public.bank_slip_readings (
  id              uuid primary key default gen_random_uuid(),
  deposit_id      uuid not null references public.bank_deposits(id) on delete cascade,
  slip_id         uuid references public.bank_deposit_slips(id) on delete cascade, -- the uploaded file
  slip_type       text not null check (slip_type in ('deposito', 'fecho_tpa', 'transferencia', 'other')),
  cash_voucher    boolean not null default false, -- internal "Saída de Caixa", never bank money
  amount          numeric(14,2) not null check (amount >= 0),
  slip_date       date,          -- printed by the bank or terminal
  production_date date,          -- day of the takings, handwritten
  reference       text,
  account_number  text,
  plates_written  text[] not null default '{}',
  raw_text        text not null,
  created_by      text default auth.email(),
  created_at      timestamptz not null default now(),
  -- Same rule as the app: a bank slip is only stored when it was fully readable
  constraint bank_slip_readings_complete check (
    slip_type = 'other'
    or (amount > 0 and slip_date is not null and reference is not null and cardinality(plates_written) > 0)
  )
);
create index if not exists bank_slip_readings_deposit on public.bank_slip_readings (deposit_id);
create index if not exists bank_slip_readings_slip on public.bank_slip_readings (slip_id);
create index if not exists bank_slip_readings_reference on public.bank_slip_readings (reference);

-- Which buses each slip covers. A lump deposit has one row per bus; the slip
-- does not say how its amount splits between them.
create table if not exists public.bank_slip_reading_vehicles (
  reading_id uuid not null references public.bank_slip_readings(id) on delete cascade,
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  primary key (reading_id, vehicle_id)
);
create index if not exists bank_slip_reading_vehicles_vehicle on public.bank_slip_reading_vehicles (vehicle_id);

alter table public.bank_slip_readings enable row level security;
alter table public.bank_slip_reading_vehicles enable row level security;
-- Read and add only: a reading is evidence, so the app can't edit one.
-- Deleting the slip or the deposit removes its readings.
create policy bank_slip_readings_select on public.bank_slip_readings for select to authenticated using (true);
create policy bank_slip_readings_insert on public.bank_slip_readings for insert to authenticated with check (true);
create policy bank_slip_reading_vehicles_select on public.bank_slip_reading_vehicles for select to authenticated using (true);
create policy bank_slip_reading_vehicles_insert on public.bank_slip_reading_vehicles for insert to authenticated with check (true);
revoke all on public.bank_slip_readings, public.bank_slip_reading_vehicles from anon;
revoke update, delete, truncate on public.bank_slip_readings, public.bank_slip_reading_vehicles from authenticated;
grant select, insert on public.bank_slip_readings, public.bank_slip_reading_vehicles to authenticated;

-- Saves all readings of an upload together, or none of them.
create or replace function public.save_bank_slip_readings(p_deposit_id uuid, p_readings jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r jsonb;
  new_id uuid;
  saved integer := 0;
begin
  for r in select value from jsonb_array_elements(p_readings) loop
    insert into public.bank_slip_readings (deposit_id, slip_id, slip_type, cash_voucher, amount, slip_date,
      production_date, reference, account_number, plates_written, raw_text)
    values (p_deposit_id, (r->>'slip_id')::uuid, r->>'slip_type', coalesce((r->>'cash_voucher')::boolean, false),
      (r->>'amount')::numeric, (r->>'slip_date')::date, (r->>'production_date')::date, nullif(trim(r->>'reference'), ''),
      nullif(trim(r->>'account_number'), ''),
      array(select jsonb_array_elements_text(coalesce(r->'plates_written', '[]'))), coalesce(r->>'raw_text', ''))
    returning id into new_id;
    insert into public.bank_slip_reading_vehicles (reading_id, vehicle_id)
      select new_id, value::uuid from jsonb_array_elements_text(coalesce(r->'vehicle_ids', '[]'))
      on conflict do nothing;
    saved := saved + 1;
  end loop;
  return saved;
end;
$$;
revoke execute on function public.save_bank_slip_readings(uuid, jsonb) from public, anon;
grant execute on function public.save_bank_slip_readings(uuid, jsonb) to authenticated;

-- One JSON document per deposit, ready to hand to an LLM for reconciliation.
-- All sums are done here, so the model only has to explain them.
create or replace view public.bank_deposit_reconciliation with (security_invoker = true) as
select
  d.id as deposit_id,
  d.deposit_date,
  d.created_at as logged_at,
  jsonb_build_object(
    'deposit', jsonb_build_object(
      'id', d.id, 'bank', d.bank_name, 'deposit_date', d.deposit_date, 'group', d.deposit_group,
      'amount_logged', d.amount, 'logged_at', d.created_at),
    'totals', jsonb_build_object(
      'currency', 'AOA',
      'expected_net', coalesce(rep.net, 0),
      'banked_on_slips', coalesce(sl.banked, 0),
      'cash_vouchers', coalesce(sl.vouchers, 0),
      'gap_after_slips', coalesce(rep.net, 0) - coalesce(sl.banked, 0),
      'gap_after_slips_and_vouchers', coalesce(rep.net, 0) - coalesce(sl.banked, 0) - coalesce(sl.vouchers, 0)),
    'vehicles', coalesce(rep.vehicles, '[]'),
    'slips', coalesce(sl.slips, '[]'),
    'plates_on_slips_without_report', coalesce(chk.extra, '[]'),
    'vehicles_not_on_any_slip', coalesce(chk.missing, '[]'),
    'files_not_read', coalesce(un.files, '[]'),
    'app_check', d.slip_verification->>'status',
    'notes', jsonb_build_array(
      'expected_net = ticket + baggage + cargo revenue minus report expenses, for the linked daily reports.',
      'cash_voucher slips are internal Saída de Caixa notes, not proof of banking.',
      'fecho_tpa amounts are gross card sales, before bank fees.',
      'A slip with several vehicles is a lump deposit; its split between them is not known.',
      'If files_not_read is not empty, banked_on_slips is incomplete.')
  ) as metadata
from public.bank_deposits d
left join lateral (
  select sum(x.net) as net,
         jsonb_agg(jsonb_build_object('plate', x.plate, 'report_date', x.report_date, 'route', x.route,
           'revenue', x.revenue, 'expenses', x.expenses, 'net', x.net) order by x.report_date, x.plate) as vehicles
  from (
    select trim(v.plate) as plate, r.report_date, r.route, m.revenue, m.expenses, m.revenue - m.expenses as net
    from public.deposit_reports dr
    join public.daily_reports r on r.id = dr.report_id
    join public.vehicles v on v.id = r.vehicle_id
    cross join lateral (select
      coalesce(r.ticket_revenue, 0) + coalesce(r.baggage_revenue, 0) + coalesce(r.cargo_revenue, 0) as revenue,
      coalesce((select sum(e.amount) from public.daily_expenses e where e.report_id = r.id), 0) as expenses) m
    where dr.deposit_id = d.id
  ) x
) rep on true
left join lateral (
  select sum(s.amount) filter (where s.slip_type <> 'other') as banked,
         sum(s.amount) filter (where s.cash_voucher) as vouchers,
         jsonb_agg(jsonb_build_object('type', s.slip_type, 'cash_voucher', s.cash_voucher, 'amount', s.amount,
           'slip_date', s.slip_date, 'production_date', s.production_date, 'reference', s.reference,
           'account', s.account_number, 'plates_written', to_jsonb(s.plates_written),
           'vehicles', coalesce((select jsonb_agg(trim(v.plate) order by v.plate)
             from public.bank_slip_reading_vehicles rv join public.vehicles v on v.id = rv.vehicle_id
             where rv.reading_id = s.id), '[]'),
           'raw_text', s.raw_text) order by s.created_at, s.id) as slips
  from public.bank_slip_readings s where s.deposit_id = d.id
) sl on true
left join lateral (
  with on_slips as (
    select distinct rv.vehicle_id from public.bank_slip_readings s
    join public.bank_slip_reading_vehicles rv on rv.reading_id = s.id
    where s.deposit_id = d.id and s.slip_type <> 'other'
  ), on_reports as (
    select distinct r.vehicle_id from public.deposit_reports dr
    join public.daily_reports r on r.id = dr.report_id where dr.deposit_id = d.id and r.vehicle_id is not null
  )
  select
    (select jsonb_agg(trim(v.plate) order by v.plate) from on_slips o join public.vehicles v on v.id = o.vehicle_id
      where o.vehicle_id not in (select vehicle_id from on_reports)) as extra,
    (select jsonb_agg(trim(v.plate) order by v.plate) from on_reports o join public.vehicles v on v.id = o.vehicle_id
      where o.vehicle_id not in (select vehicle_id from on_slips)) as missing
) chk on true
left join lateral (
  select jsonb_agg(f.file_name order by f.upload_date) as files from public.bank_deposit_slips f
  where f.deposit_id = d.id and not exists (select 1 from public.bank_slip_readings s where s.slip_id = f.id)
) un on true;
revoke all on public.bank_deposit_reconciliation from anon, authenticated;
grant select on public.bank_deposit_reconciliation to authenticated;
