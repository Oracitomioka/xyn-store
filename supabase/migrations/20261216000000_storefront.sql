create extension if not exists pgcrypto with schema extensions;

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
revoke all on function public.handle_new_user() from public, anon, authenticated;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description text not null default '' check (length(description) <= 4000),
  category text not null check (category in ('Análise', 'Estatísticas', 'Customização', 'Treino', 'Popular')),
  price_cents integer not null check (price_cents between 100 and 100000000),
  image_url text,
  asset_path text,
  is_active boolean not null default true,
  is_featured boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index products_active_category_idx on public.products (category, created_at desc) where is_active;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();
revoke all on function public.set_updated_at() from public, anon, authenticated;

create or replace function public.is_store_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role' = 'admin', false);
$$;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  customer_email text not null,
  request_key uuid not null,
  status text not null default 'pending' check (status in ('pending', 'awaiting_confirmation', 'paid', 'cancelled')),
  total_cents bigint not null check (total_cents > 0),
  currency text not null default 'BRL' check (currency = 'BRL'),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  unique (user_id, request_key)
);

create index orders_user_created_idx on public.orders (user_id, created_at desc);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete restrict,
  product_id uuid references public.products (id) on delete set null,
  product_name text not null,
  quantity integer not null check (quantity between 1 and 10),
  unit_price_cents integer not null check (unit_price_cents > 0),
  asset_path text
);

create index order_items_order_idx on public.order_items (order_id);

create table public.entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  order_item_id uuid not null unique references public.order_items (id) on delete restrict,
  product_id uuid references public.products (id) on delete set null,
  activated_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index entitlements_user_idx on public.entitlements (user_id, activated_at desc);

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.entitlements enable row level security;

grant execute on function public.is_store_admin() to anon, authenticated;

create policy "Users read their own profile"
  on public.profiles for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Anyone reads active products; admins read all"
  on public.products for select to anon, authenticated
  using (is_active or (select public.is_store_admin()));

create policy "Admins create products"
  on public.products for insert to authenticated
  with check ((select public.is_store_admin()));

create policy "Admins update products"
  on public.products for update to authenticated
  using ((select public.is_store_admin()))
  with check ((select public.is_store_admin()));

create policy "Admins delete products"
  on public.products for delete to authenticated
  using ((select public.is_store_admin()));

create policy "Users read their own orders"
  on public.orders for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Admins read all orders"
  on public.orders for select to authenticated
  using ((select public.is_store_admin()));

create policy "Users read items from their own orders"
  on public.order_items for select to authenticated
  using (
    exists (
      select 1 from public.orders
      where orders.id = order_items.order_id
        and orders.user_id = (select auth.uid())
    )
  );

create policy "Admins read all order items"
  on public.order_items for select to authenticated
  using ((select public.is_store_admin()));

create policy "Users read their own entitlements"
  on public.entitlements for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.profiles, public.products, public.orders, public.order_items, public.entitlements from anon, authenticated;
grant select on public.profiles, public.products, public.orders, public.order_items, public.entitlements to authenticated;
grant select on public.products to anon;
grant insert, update, delete on public.products to authenticated;

create or replace function public.create_store_order(
  p_product_id uuid,
  p_quantity integer,
  p_request_key uuid
)
returns table (order_id uuid, total_cents bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_customer_email text;
  v_email_confirmed_at timestamptz;
  v_product public.products%rowtype;
  v_order_id uuid;
  v_total_cents bigint;
  v_item public.order_items%rowtype;
begin
  if v_user_id is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  select email, email_confirmed_at
  into v_customer_email, v_email_confirmed_at
  from auth.users
  where id = v_user_id;
  if v_customer_email is null or v_customer_email = '' or v_email_confirmed_at is null then
    raise exception 'confirmed email required' using errcode = '28000';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 10 or p_request_key is null then
    raise exception 'invalid order request' using errcode = '22023';
  end if;

  select * into v_product
  from public.products
  where id = p_product_id and is_active
  for share;

  if not found then
    raise exception 'product unavailable' using errcode = 'P0002';
  end if;

  v_total_cents := v_product.price_cents::bigint * p_quantity;

  insert into public.orders (user_id, customer_email, request_key, total_cents)
  values (v_user_id, v_customer_email, p_request_key, v_total_cents)
  on conflict (user_id, request_key) do nothing
  returning id into v_order_id;

  if v_order_id is null then
    select id, orders.total_cents
    into v_order_id, v_total_cents
    from public.orders
    where user_id = v_user_id and request_key = p_request_key
    for update;

    select * into v_item
    from public.order_items
    where order_items.order_id = v_order_id;

    if not found
      or v_item.product_id is distinct from p_product_id
      or v_item.quantity is distinct from p_quantity then
      raise exception 'idempotency key already used for a different order' using errcode = '22023';
    end if;
  else
    insert into public.order_items (order_id, product_id, product_name, quantity, unit_price_cents, asset_path)
    values (v_order_id, v_product.id, v_product.name, p_quantity, v_product.price_cents, v_product.asset_path);
  end if;

  return query select v_order_id, v_total_cents;
end;
$$;

revoke all on function public.create_store_order(uuid, integer, uuid) from public, anon;
grant execute on function public.create_store_order(uuid, integer, uuid) to authenticated;

create or replace function public.request_manual_pix_confirmation(
  p_order_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_status text;
begin
  if v_user_id is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  select status into v_status
  from public.orders
  where id = p_order_id and user_id = v_user_id
  for update;

  if not found then
    raise exception 'order not found' using errcode = 'P0002';
  end if;

  if v_status = 'pending' then
    update public.orders
    set status = 'awaiting_confirmation'
    where id = p_order_id;
    return 'awaiting_confirmation';
  end if;

  if v_status in ('awaiting_confirmation', 'paid') then
    return v_status;
  end if;

  raise exception 'order cannot request payment confirmation' using errcode = '22023';
end;
$$;

revoke all on function public.request_manual_pix_confirmation(uuid) from public, anon;
grant execute on function public.request_manual_pix_confirmation(uuid) to authenticated;

create or replace function public.confirm_manual_pix_payment(
  p_order_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id uuid := auth.uid();
  v_order public.orders%rowtype;
begin
  if v_admin_id is null or not public.is_store_admin() then
    raise exception 'administrator role required' using errcode = '42501';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'order not found' using errcode = 'P0002';
  end if;

  if v_order.status = 'paid' then
    return 'paid';
  end if;
  if v_order.status not in ('pending', 'awaiting_confirmation') then
    raise exception 'order is not awaiting manual PIX confirmation' using errcode = '22023';
  end if;

  update public.orders
  set status = 'paid', paid_at = now()
  where id = p_order_id;

  insert into public.entitlements (user_id, order_item_id, product_id)
  select v_order.user_id, items.id, items.product_id
  from public.order_items as items
  where items.order_id = p_order_id
  on conflict (order_item_id) do nothing;

  return 'paid';
end;
$$;

revoke all on function public.confirm_manual_pix_payment(uuid) from public, anon;
grant execute on function public.confirm_manual_pix_payment(uuid) to authenticated;

insert into storage.buckets (id, name, public)
values ('product-files', 'product-files', false)
on conflict (id) do update
set public = false, file_size_limit = 52428800;

create policy "Admins view product files"
  on storage.objects for select to authenticated
  using (bucket_id = 'product-files' and (select public.is_store_admin()));

create policy "Admins upload product files"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'product-files' and (select public.is_store_admin()));

create policy "Admins update product files"
  on storage.objects for update to authenticated
  using (bucket_id = 'product-files' and (select public.is_store_admin()))
  with check (bucket_id = 'product-files' and (select public.is_store_admin()));

create policy "Admins delete product files"
  on storage.objects for delete to authenticated
  using (bucket_id = 'product-files' and (select public.is_store_admin()));
