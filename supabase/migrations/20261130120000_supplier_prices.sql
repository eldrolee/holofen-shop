-- Holofen 供应商价格表（2026-11-30 店主要：后台记录每个供应商每个商品的价格，跟进货单、询价单连接）。
-- 一个供应商 + 一个商品只有一行「目前的价格」；旧价格留在 prev_price_cents 和 history（最近 20 次）。
-- 只有有「进货」权限的员工和店主读写得到，顾客和访客读不到。
create table if not exists public.supplier_prices (
  id uuid primary key default gen_random_uuid(),
  supplier text not null check (length(btrim(supplier)) between 1 and 120),
  product_id text not null check (length(product_id) between 1 and 60),
  unit_price_cents integer check (unit_price_cents is null or unit_price_cents >= 0),
  currency text not null default 'MYR' check (currency ~ '^[A-Z]{3}$'),
  moq integer check (moq is null or moq >= 0),
  lead_days integer check (lead_days is null or lead_days >= 0),
  units_per_case integer check (units_per_case is null or units_per_case >= 0),
  available_qty integer check (available_qty is null or available_qty >= 0),
  supplier_sku text not null default '' check (length(supplier_sku) <= 80),
  note text not null default '' check (length(note) <= 500),
  quoted_on date,
  source text not null default 'manual' check (source in ('manual','rfq')),
  history jsonb not null default '[]'::jsonb,
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  unique (supplier, product_id)
);
create index if not exists supplier_prices_product on public.supplier_prices (product_id);
alter table public.supplier_prices enable row level security;
create policy supplier_prices_staff on public.supplier_prices for all to authenticated
  using (public.has_perm('stock')) with check (public.has_perm('stock'));
grant select, insert, update, delete on public.supplier_prices to authenticated;

create or replace function public.supplier_prices_guard() returns trigger language plpgsql as $$
begin
  new.supplier := btrim(new.supplier);
  new.updated_by := coalesce(auth.jwt() ->> 'email', '');
  new.updated_at := now();
  if tg_op = 'UPDATE' and (new.unit_price_cents is distinct from old.unit_price_cents or new.currency is distinct from old.currency) and old.unit_price_cents is not null then
    new.history := (jsonb_build_array(jsonb_build_object('p', old.unit_price_cents, 'c', old.currency, 'd', coalesce(old.quoted_on::text, to_char(old.updated_at, 'YYYY-MM-DD')))) || coalesce(old.history, '[]'::jsonb));
    new.history := (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select x from jsonb_array_elements(new.history) with ordinality t(x, n) where n <= 20 order by n) s);
  elsif tg_op = 'UPDATE' then
    new.history := old.history;
  else
    new.history := '[]'::jsonb;
  end if;
  return new;
end $$;
create or replace trigger supplier_prices_guard before insert or update on public.supplier_prices for each row execute function public.supplier_prices_guard();
