-- Purchases reach the shelf the moment they are approved: nobody printed NILO labels, so
-- approved stock sat "awaiting receipt" and could not be used. A part's own barcode (tyres
-- carry one) can be tagged onto one shelf unit, so that exact part is traced to its vehicle.

alter table nilo_units add column barcode text unique;

-- Creates the missing units of an approved line, already on the shelf. Returns all its codes.
create or replace function nilo_generate_labels(p_line uuid) returns setof text language plpgsql as $$
declare l nilo_invoice_lines; inv nilo_invoices;
begin
  select * into l from nilo_invoice_lines where id = p_line for update;
  if l.id is null then raise exception 'line not found'; end if;
  select * into inv from nilo_invoices where id = l.invoice_id;
  if inv.status <> 'approved' then raise exception 'invoice % is not approved', coalesce(inv.invoice_no, inv.id::text); end if;
  if l.item_id is null then raise exception 'name the item before printing labels'; end if;
  with u as (
    insert into nilo_units(line_id, remaining, status)
    select p_line, coalesce(l.container_size, 1), 'in_stock'
    from generate_series(1, ceil(l.quantity)::int - l.labels_generated)
    returning id, remaining
  )
  insert into nilo_movements(unit_id, type, quantity, user_email)
  select id, 'receive', remaining, coalesce(inv.approved_by, 'auto: approved') from u;
  update nilo_invoice_lines set labels_generated = ceil(quantity)::int where id = p_line;
  return query select code from nilo_units where line_id = p_line order by code;
end $$;

-- Puts every line of an approved invoice on the shelf. Safe to run twice.
create function nilo_shelve_invoice(p_invoice uuid) returns void language plpgsql as $$
declare l uuid;
begin
  for l in
    select li.id from nilo_invoice_lines li join nilo_invoices i on i.id = li.invoice_id
    where i.id = p_invoice and i.status = 'approved' and i.origin <> 'legacy'
      and li.item_id is not null and li.labels_generated < ceil(li.quantity)
  loop
    perform nilo_generate_labels(l);
  end loop;
end $$;

-- Invoices that pass every check are approved on insert; shelve them in the same transaction.
create function nilo_shelve_on_line() returns trigger language plpgsql as $$
begin
  perform nilo_shelve_invoice(new.invoice_id);
  return null;
end $$;

create trigger nilo_lines_shelve after insert on nilo_invoice_lines
  for each row execute function nilo_shelve_on_line();

-- An approver's sign-off shelves a flagged invoice.
create function nilo_shelve_on_approve() returns trigger language plpgsql as $$
begin
  perform nilo_shelve_invoice(new.id);
  return null;
end $$;

create trigger nilo_invoices_shelve after update of status on nilo_invoices
  for each row when (new.status = 'approved' and old.status <> 'approved')
  execute function nilo_shelve_on_approve();

-- Tags a part's own barcode onto its oldest untagged shelf unit.
create function nilo_tag_barcode(p_barcode text, p_item uuid) returns nilo_units language plpgsql as $$
declare u nilo_units; b text := upper(trim(p_barcode));
begin
  if b = '' then raise exception 'empty barcode'; end if;
  if exists (select 1 from nilo_units where barcode = b or code = b) then
    raise exception '% is already tagged', b;
  end if;
  select un.* into u from nilo_units un join nilo_invoice_lines l on l.id = un.line_id
  where l.item_id = p_item and un.status = 'in_stock' and un.barcode is null
  order by un.created_at, un.code limit 1 for update of un;
  if u.id is null then
    raise exception 'no untagged % on the shelf: log its purchase first', (select name from nilo_items where id = p_item);
  end if;
  update nilo_units set barcode = b where id = u.id returning * into u;
  return u;
end $$;

-- Lets a maintenance job pin units by barcode as well as by NILO code.
create or replace function nilo_set_record_parts(p_company text, p_record uuid, p_plate text, p_user text,
                                                 p_parts jsonb, p_codes text[] default '{}')
returns void language plpgsql as $$
declare
  r record; need numeric; take numeric; u record;
begin
  for r in
    with want as (
      select (e->>'item_id')::uuid item_id, sum((e->>'quantity')::numeric) qty
      from jsonb_array_elements(p_parts) e group by 1
    ), have as (
      select l.item_id, sum(case m.type when 'consume' then m.quantity else -m.quantity end) qty
      from nilo_movements m join nilo_units un on un.id = m.unit_id join nilo_invoice_lines l on l.id = un.line_id
      where m.maintenance_record_id = p_record and m.company = p_company and m.type in ('consume', 'receive')
      group by 1
    )
    select coalesce(w.item_id, h.item_id) item_id, coalesce(w.qty, 0) - coalesce(h.qty, 0) delta
    from want w full join have h on h.item_id = w.item_id
  loop
    if r.delta > 0 then
      need := r.delta;
      for u in
        select un.id, un.remaining from nilo_units un join nilo_invoice_lines l on l.id = un.line_id
        where l.item_id = r.item_id and un.status = 'in_stock'
        order by coalesce(un.code = any(p_codes) or un.barcode = any(p_codes), false) desc, un.created_at, un.code
        for update of un
      loop
        exit when need <= 0;
        take := least(need, u.remaining);
        update nilo_units set remaining = remaining - take,
          status = case when remaining - take = 0 then 'consumed' else 'in_stock' end where id = u.id;
        insert into nilo_movements(unit_id, type, quantity, company, vehicle_plate, maintenance_record_id, user_email)
        values (u.id, 'consume', take, p_company, p_plate, p_record, p_user);
        need := need - take;
      end loop;
      if need > 0 then
        raise exception 'not enough stock of %: % short', (select name from nilo_items where id = r.item_id), need;
      end if;
    elsif r.delta < 0 then
      need := -r.delta;
      for u in
        select un.id, sum(case m.type when 'consume' then m.quantity else -m.quantity end) net, max(m.id) last
        from nilo_movements m join nilo_units un on un.id = m.unit_id join nilo_invoice_lines l on l.id = un.line_id
        where m.maintenance_record_id = p_record and m.company = p_company and l.item_id = r.item_id
          and m.type in ('consume', 'receive')
        group by un.id having sum(case m.type when 'consume' then m.quantity else -m.quantity end) > 0
        order by last desc
      loop
        exit when need <= 0;
        take := least(need, u.net);
        update nilo_units set remaining = remaining + take, status = 'in_stock' where id = u.id;
        insert into nilo_movements(unit_id, type, quantity, company, vehicle_plate, maintenance_record_id, user_email)
        values (u.id, 'receive', take, p_company, p_plate, p_record, p_user);
        need := need - take;
      end loop;
    end if;
  end loop;
end $$;

-- Printed labels are no longer scanned in.
drop function nilo_receive(text, text);

revoke all on function nilo_shelve_invoice(uuid), nilo_shelve_on_line(), nilo_shelve_on_approve(), nilo_tag_barcode(text, uuid)
  from public, anon, authenticated;

-- Backfill: labelled units onto the shelf, then every approved purchase still waiting.
with u as (
  update nilo_units set status = 'in_stock' where status = 'labelled' returning id, remaining
)
insert into nilo_movements(unit_id, type, quantity, user_email)
select id, 'receive', remaining, 'auto: approved' from u;

select nilo_shelve_invoice(id) from nilo_invoices where status = 'approved' and origin <> 'legacy';
