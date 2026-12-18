-- Instalments paid back against a loan. The running balance is derived at read
-- time (loan amount minus payments to date), never stored.
create table if not exists public.loan_payments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans(id) on delete cascade,
  amount numeric(14, 2) not null check (amount > 0),
  payment_date date not null,
  bank_reference text,
  from_account text,
  documents jsonb not null default '[]'::jsonb,
  notes text,
  created_by text,
  created_at timestamptz not null default now()
);

create index if not exists loan_payments_loan_id_idx on public.loan_payments (loan_id, payment_date);

alter table public.loan_payments enable row level security;

drop policy if exists authenticated_all on public.loan_payments;
create policy authenticated_all on public.loan_payments
  for all to authenticated using (true) with check (true);
