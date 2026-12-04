-- Nilo as a company: running costs, bank statements, and which bank payment paid which expense.
-- Stock purchases are not copied here; the app reads them from nilo_invoices as expenses.

create table nilo_expenses (
  id uuid primary key default gen_random_uuid(),
  expense_date date not null,
  -- lib/nilo/expenses.ts MANUAL_CATEGORIES
  category text not null check (category in (
    'salaries', 'rent', 'utilities', 'tools_equipment', 'transport_fuel',
    'taxes_fees', 'bank_charges', 'communications', 'premises_repairs', 'other')),
  description text,
  amount numeric(14, 2) not null check (amount > 0),
  paid_from text not null default 'bank' check (paid_from in ('bank', 'cash')),
  files jsonb not null default '[]',
  created_by text not null,
  source_company text not null check (source_company in ('royal', 'impala')),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by text,
  check ((voided_at is null) = (voided_by is null))
);

-- Null = paid from the bank, like every purchase before this column existed.
alter table nilo_invoices add column paid_from text check (paid_from in ('bank', 'cash'));

create table nilo_bank_statements (
  id uuid primary key default gen_random_uuid(),
  bank text,
  account_no text not null,
  period_start date not null,
  period_end date not null,
  opening_balance numeric(14, 2),
  closing_balance numeric(14, 2),
  file_path text not null,
  file_sha256 text not null unique,
  ocr_raw jsonb,
  uploaded_by text not null,
  created_at timestamptz not null default now(),
  check (period_start <= period_end)
);

create table nilo_bank_lines (
  id uuid primary key default gen_random_uuid(),
  statement_id uuid not null references nilo_bank_statements(id) on delete cascade,
  line_no int not null,
  tx_date date not null,
  description text not null default '',
  amount numeric(14, 2) not null check (amount > 0),
  direction text not null check (direction in ('debit', 'credit')),
  balance numeric(14, 2),
  unique (statement_id, line_no)
);

-- One payment can cover several expenses, and one expense can be paid in parts.
-- expense_id points at nilo_expenses or nilo_invoices depending on expense_kind.
create table nilo_bank_matches (
  id uuid primary key default gen_random_uuid(),
  bank_line_id uuid not null references nilo_bank_lines(id),
  expense_kind text not null check (expense_kind in ('manual', 'purchase')),
  expense_id uuid not null,
  amount numeric(14, 2) not null check (amount > 0),
  matched_by text not null,
  created_at timestamptz not null default now(),
  unique (bank_line_id, expense_kind, expense_id)
);

create index nilo_bank_matches_expense on nilo_bank_matches (expense_kind, expense_id);

do $$
declare t text;
begin
  foreach t in array array['nilo_expenses', 'nilo_bank_statements', 'nilo_bank_lines', 'nilo_bank_matches'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

insert into storage.buckets (id, name, public) values
  ('nilo-expenses', 'nilo-expenses', false),
  ('nilo-bank', 'nilo-bank', false);
