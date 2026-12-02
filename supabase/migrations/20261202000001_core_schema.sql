-- ============================================================
-- יומן עבודה לאתרי בנייה – מבנה הנתונים הבסיסי
-- כל טבלה מקבלת מזהה קבוע (uuid) שלא משתנה לעולם.
-- ============================================================

-- ---------- סוגים ----------
create type public.user_role   as enum ('foreman', 'pm', 'admin');
create type public.user_status as enum ('pending', 'active', 'rejected', 'blocked');

-- ---------- הגדרות כלליות ----------
create table public.app_settings (
  key   text primary key,
  value jsonb not null
);

-- התאריך של היום לפי שעון ישראל
create or replace function public.israel_today() returns date
language sql stable as $$
  select (now() at time zone 'Asia/Jerusalem')::date
$$;

-- ---------- משתמשים ----------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '',
  phone       text,
  email       text,
  role        public.user_role   not null default 'foreman',
  status      public.user_status not null default 'pending',
  created_at  timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid references public.profiles(id)
);

-- ---------- אתרים ----------
-- "אתר" הוא יחידה עצמאית: מודולים עתידיים (תקציב, חשבונות, לו"ז) יתחברו אליו לפי site_id.
create table public.sites (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  address     text,
  city        text default 'רחובות',
  start_date  date,
  end_date    date,
  status      text not null default 'active' check (status in ('active', 'closed')),
  floors      text[] not null default '{}',
  elements    text[] not null default '{}',
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id),
  closed_at   timestamptz,
  closed_by   uuid references public.profiles(id)
);

-- גישה של משתמש לאתר (כולל החלפה זמנית עם תאריך סיום)
create table public.site_access (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  site_id     uuid not null references public.sites(id) on delete cascade,
  valid_from  date,
  valid_until date,
  note        text,
  granted_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now(),
  unique (user_id, site_id)
);

-- הרשאה לדוחות וסיכומים. site_id ריק = כל האתרים.
create table public.report_access (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  site_id    uuid references public.sites(id) on delete cascade,
  can_export boolean not null default false,
  created_at timestamptz not null default now(),
  unique nulls not distinct (user_id, site_id)
);

-- ---------- סעיפי סגירת יום ----------
create table public.day_sections (
  key      text primary key,
  label    text not null,
  sort     int  not null default 0,
  required boolean not null default true
);

-- ---------- סוגי דיווח (ניתנים לעריכה בלי קוד) ----------
-- fields: רשימת שדות. כל שדה: {key,label,type,options,unit,required,quantity,returned,show_if,remember}
create table public.event_types (
  key            text primary key,
  label          text not null,
  icon           text,
  section        text not null references public.day_sections(key),
  has_supplier   boolean not null default true,
  supplier_required boolean not null default false,
  requires_doc   boolean not null default false,
  doc_label      text not null default 'תעודת משלוח',
  qty_unit       text,               -- יחידת הכמות הקבועה (מ"ק, ק"ג ...)
  qty_unit_field text,               -- או: שדה שממנו נלקחת היחידה
  qty_from_times boolean not null default false, -- כמות = שעות בין start_time ל-end_time
  fields         jsonb not null default '[]',
  sort           int not null default 0,
  active         boolean not null default true
);

-- ---------- ספקים ----------
create table public.suppliers (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  categories   text[] not null default '{}',  -- מפתחות של סוגי דיווח
  default_unit text,
  phone        text,
  active       boolean not null default true,
  status       text not null default 'approved' check (status in ('approved', 'pending', 'merged')),
  merged_into  uuid references public.suppliers(id),
  note         text,
  created_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now()
);
create unique index suppliers_name_uq on public.suppliers (lower(trim(name))) where status <> 'merged';

-- ---------- אירועים (דיווחים) ----------
create table public.events (
  id               uuid primary key default gen_random_uuid(), -- נוצר בטלפון, כדי ששליחה חוזרת לא תכפיל
  site_id          uuid not null references public.sites(id),
  work_date        date not null,
  event_time       time not null default ((now() at time zone 'Asia/Jerusalem')::time(0)),
  type_key         text not null references public.event_types(key),
  supplier_id      uuid references public.suppliers(id),
  data             jsonb not null default '{}',
  notes            text,
  doc_required     boolean not null default false,
  has_doc          boolean not null default false,
  doc_number       text,
  doc_signed_by    text,
  doc_status       text check (doc_status in ('ok', 'invalid', 'missing_items', 'returned')),
  is_late          boolean not null default false,
  is_amended       boolean not null default false,
  amendment_reason text,
  reported_by      uuid not null default auth.uid() references public.profiles(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz
);
create index events_site_date_idx on public.events (site_id, work_date);
create index events_supplier_idx  on public.events (supplier_id, work_date);

-- ---------- קבצים מצורפים (תעודות ותמונות) ----------
create table public.attachments (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references public.events(id) on delete cascade,
  site_id      uuid not null references public.sites(id),
  kind         text not null check (kind in ('doc', 'photo')),
  storage_path text not null,
  mime         text,
  size_bytes   int,
  uploaded_by  uuid default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now()
);
create index attachments_event_idx on public.attachments (event_id);

-- ---------- סגירת יום ----------
create table public.day_closures (
  site_id               uuid not null references public.sites(id),
  work_date             date not null,
  kind                  text not null check (kind in ('closed', 'site_closed')),
  site_closed_reason    text,
  section_marks         jsonb not null default '{}',  -- {"concrete":"none"}
  acknowledged_warnings jsonb not null default '[]',
  plan_tomorrow         text,
  notes                 text,
  closed_by             uuid references public.profiles(id),
  closed_at             timestamptz not null default now(),
  primary key (site_id, work_date)
);

-- ---------- התראות ----------
create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text,
  link       text,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

-- ---------- יומן שינויים ----------
create table public.audit_log (
  id         bigserial primary key,
  table_name text not null,
  row_id     text,
  action     text not null,
  old_data   jsonb,
  new_data   jsonb,
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now()
);
create index audit_log_row_idx on public.audit_log (table_name, row_id);

-- ============================================================
-- פונקציות הרשאה
-- ============================================================
create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'active')
$$;

create or replace function public.is_pm() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'active' and role in ('pm', 'admin'))
$$;

create or replace function public.has_site_access(p_site uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_pm() or (
    public.is_active() and exists (
      select 1 from site_access sa
      where sa.user_id = auth.uid() and sa.site_id = p_site
        and (sa.valid_from  is null or sa.valid_from  <= public.israel_today())
        and (sa.valid_until is null or sa.valid_until >= public.israel_today())
    )
  )
$$;

create or replace function public.can_view_reports(p_site uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_pm() or (
    public.is_active() and exists (
      select 1 from report_access ra
      where ra.user_id = auth.uid() and (ra.site_id is null or ra.site_id = p_site)
    )
  )
$$;

create or replace function public.can_export(p_site uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_pm() or (
    public.is_active() and exists (
      select 1 from report_access ra
      where ra.user_id = auth.uid() and ra.can_export and (ra.site_id is null or ra.site_id = p_site)
    )
  )
$$;

-- שליחת התראה לכל מנהלי הפרויקט
create or replace function public.notify_pms(p_kind text, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, kind, title, body, link)
  select id, p_kind, p_title, p_body, p_link from profiles
  where status = 'active' and role in ('pm', 'admin')
$$;

-- ============================================================
-- טריגרים
-- ============================================================

-- משתמש חדש נרשם -> נוצר פרופיל "ממתין לאישור" ומנהלי הפרויקט מקבלים התראה.
-- אם המייל מופיע ב-app_settings.bootstrap_pm_emails הוא נכנס ישר כמנהל פרויקט.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_bootstrap boolean;
begin
  select exists (
    select 1 from app_settings s, jsonb_array_elements_text(s.value) e
    where s.key = 'bootstrap_pm_emails' and lower(e) = lower(new.email)
  ) into v_bootstrap;

  insert into profiles (id, full_name, phone, email, role, status, approved_at)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    new.raw_user_meta_data->>'phone',
    new.email,
    case when v_bootstrap then 'pm'::user_role else 'foreman'::user_role end,
    case when v_bootstrap then 'active'::user_status else 'pending'::user_status end,
    case when v_bootstrap then now() end
  );

  if not v_bootstrap then
    perform notify_pms('user_pending', 'משתמש חדש ממתין לאישור',
      coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), new.email), '/admin/users/');
  end if;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- רק מנהל פרויקט משנה תפקיד/סטטוס
create or replace function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_pm()
     and (new.role is distinct from old.role or new.status is distinct from old.status) then
    raise exception 'אין הרשאה לשנות תפקיד או סטטוס';
  end if;
  if new.status = 'active' and old.status <> 'active' then
    new.approved_at := now();
    new.approved_by := auth.uid();
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
for each row execute function public.guard_profile_update();

-- ספק שנוסף ע"י מי שאינו מנהל פרויקט -> "ממתין לאישור" + התראה
create or replace function public.handle_new_supplier() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_by := coalesce(new.created_by, auth.uid());
  if auth.uid() is not null and not is_pm() then
    new.status := 'pending';
    new.active := true;
  end if;
  return new;
end $$;
create trigger suppliers_before_insert before insert on public.suppliers
for each row execute function public.handle_new_supplier();

create or replace function public.notify_new_supplier() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'pending' then
    perform notify_pms('supplier_pending', 'ספק חדש ממתין לאישור', new.name, '/admin/suppliers/');
  end if;
  return new;
end $$;
create trigger suppliers_after_insert after insert on public.suppliers
for each row execute function public.notify_new_supplier();

-- אירועים: תאריך, איחור, תעודה חובה, נעילת יום סגור
create or replace function public.day_is_closed(p_site uuid, p_date date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from day_closures where site_id = p_site and work_date = p_date)
$$;

create or replace function public.events_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_site_status text;
  v_substantive boolean;
  v_bypass boolean := coalesce(current_setting('app.bypass_day_lock', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    select status into v_site_status from sites where id = new.site_id;
    if v_site_status is distinct from 'active' then
      raise exception 'האתר סגור – אי אפשר לדווח בו';
    end if;
    if new.work_date > israel_today() then
      raise exception 'אי אפשר לדווח על תאריך עתידי';
    end if;
    if auth.uid() is not null then
      new.reported_by := auth.uid();
    end if;
    new.is_late := new.work_date < israel_today();
    select requires_doc into new.doc_required from event_types where key = new.type_key;
    new.has_doc := false;
    new.created_at := now();
    v_substantive := true;
  else
    if new.work_date > israel_today() then
      raise exception 'אי אפשר לדווח על תאריך עתידי';
    end if;
    -- שדות שאסור לשנות ידנית
    new.reported_by := old.reported_by;
    new.created_at  := old.created_at;
    if new.type_key is distinct from old.type_key then
      select requires_doc into new.doc_required from event_types where key = new.type_key;
    end if;
    v_substantive := (new.site_id, new.work_date, new.event_time, new.type_key, new.supplier_id, new.data, new.deleted_at)
                     is distinct from
                     (old.site_id, old.work_date, old.event_time, old.type_key, old.supplier_id, old.data, old.deleted_at);
  end if;

  -- יום סגור: כל שינוי מהותי דורש סיבה. הוספת תעודה/מספר תעודה מותרת תמיד.
  if v_substantive and not v_bypass and (
       day_is_closed(new.site_id, new.work_date)
       or (tg_op = 'UPDATE' and day_is_closed(old.site_id, old.work_date))) then
    if coalesce(trim(new.amendment_reason), '') = ''
       or (tg_op = 'UPDATE' and new.amendment_reason is not distinct from old.amendment_reason) then
      raise exception 'היום כבר נסגר – כדי לשנות צריך לכתוב סיבה';
    end if;
    new.is_amended := true;
  end if;

  new.updated_at := now();
  return new;
end $$;
create trigger events_before_write before insert or update on public.events
for each row execute function public.events_before_write();

-- עדכון "יש תעודה" לפי הקבצים המצורפים
create or replace function public.sync_event_has_doc() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_event uuid := coalesce(new.event_id, old.event_id);
begin
  update events set has_doc = exists (select 1 from attachments where event_id = v_event and kind = 'doc')
  where id = v_event;
  return null;
end $$;
create trigger attachments_sync_doc after insert or delete on public.attachments
for each row execute function public.sync_event_has_doc();

-- יומן שינויים כללי
create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id text;
begin
  if tg_op = 'DELETE' then
    v_id := coalesce(to_jsonb(old)->>'id', to_jsonb(old)->>'key', (to_jsonb(old)->>'site_id') || '/' || (to_jsonb(old)->>'work_date'));
    insert into audit_log (table_name, row_id, action, old_data) values (tg_table_name, v_id, tg_op, to_jsonb(old));
    return old;
  end if;
  v_id := coalesce(to_jsonb(new)->>'id', to_jsonb(new)->>'key', (to_jsonb(new)->>'site_id') || '/' || (to_jsonb(new)->>'work_date'));
  insert into audit_log (table_name, row_id, action, old_data, new_data)
  values (tg_table_name, v_id, tg_op, case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','sites','site_access','report_access','suppliers','event_types',
                           'events','attachments','day_closures','app_settings'] loop
    execute format('create trigger %I_audit after insert or update or delete on public.%I
                    for each row execute function public.audit_trigger()', t, t);
  end loop;
end $$;

-- ============================================================
-- פעולות (RPC)
-- ============================================================

-- סגירת יום: אי אפשר לסגור כשיש סעיף חובה שלא דווח בו ולא סומן "אין היום"
create or replace function public.close_day(
  p_site uuid, p_date date, p_marks jsonb, p_plan text, p_notes text, p_ack jsonb default '[]'
) returns void language plpgsql security definer set search_path = public as $$
declare v_missing text;
begin
  if not has_site_access(p_site) then raise exception 'אין גישה לאתר'; end if;
  if (select status from sites where id = p_site) <> 'active' then raise exception 'האתר סגור'; end if;
  if p_date > israel_today() then raise exception 'אי אפשר לסגור יום עתידי'; end if;
  if day_is_closed(p_site, p_date) then raise exception 'היום כבר נסגר'; end if;

  select string_agg(ds.label, ', ' order by ds.sort) into v_missing
  from day_sections ds
  where ds.required
    and coalesce(p_marks->>ds.key, '') <> 'none'
    and not exists (
      select 1 from events e join event_types et on et.key = e.type_key
      where e.site_id = p_site and e.work_date = p_date and e.deleted_at is null and et.section = ds.key);

  if v_missing is not null then
    raise exception 'יש סעיפים שלא סומנו: %', v_missing;
  end if;

  insert into day_closures (site_id, work_date, kind, section_marks, acknowledged_warnings, plan_tomorrow, notes, closed_by)
  values (p_site, p_date, 'closed', coalesce(p_marks, '{}'), coalesce(p_ack, '[]'), p_plan, p_notes, auth.uid());
end $$;

-- "אתר סגור היום" בלחיצה אחת
create or replace function public.close_day_site_closed(p_site uuid, p_date date, p_reason text, p_notes text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_site_access(p_site) then raise exception 'אין גישה לאתר'; end if;
  if (select status from sites where id = p_site) <> 'active' then raise exception 'האתר סגור'; end if;
  if p_date > israel_today() then raise exception 'אי אפשר לסגור יום עתידי'; end if;
  if day_is_closed(p_site, p_date) then raise exception 'היום כבר נסגר'; end if;
  insert into day_closures (site_id, work_date, kind, site_closed_reason, notes, closed_by)
  values (p_site, p_date, 'site_closed', p_reason, p_notes, auth.uid());
end $$;

-- פתיחה מחדש של יום סגור (מנהל פרויקט בלבד)
create or replace function public.reopen_day(p_site uuid, p_date date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_pm() then raise exception 'רק מנהל פרויקט יכול לפתוח יום מחדש'; end if;
  delete from day_closures where site_id = p_site and work_date = p_date;
end $$;

-- איחוד ספק לתוך ספק קיים: כל הדיווחים עוברים לשם האחיד
create or replace function public.merge_supplier(p_from uuid, p_into uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_pm() then raise exception 'רק מנהל פרויקט יכול לאחד ספקים'; end if;
  if p_from = p_into then raise exception 'אי אפשר לאחד ספק עם עצמו'; end if;
  perform set_config('app.bypass_day_lock', 'on', true);
  update events set supplier_id = p_into where supplier_id = p_from;
  update suppliers s set categories = (
      select array(select distinct unnest(s.categories || f.categories)))
    from suppliers f where s.id = p_into and f.id = p_from;
  update suppliers set status = 'merged', merged_into = p_into, active = false where id = p_from;
  update suppliers set merged_into = p_into where merged_into = p_from;
  update notifications set read_at = now() where kind = 'supplier_pending' and read_at is null
    and body = (select name from suppliers where id = p_from);
end $$;

-- ============================================================
-- הרשאות שורה (RLS)
-- ============================================================
alter table public.app_settings  enable row level security;
alter table public.profiles      enable row level security;
alter table public.sites         enable row level security;
alter table public.site_access   enable row level security;
alter table public.report_access enable row level security;
alter table public.day_sections  enable row level security;
alter table public.event_types   enable row level security;
alter table public.suppliers     enable row level security;
alter table public.events        enable row level security;
alter table public.attachments   enable row level security;
alter table public.day_closures  enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_log     enable row level security;

create policy settings_pm on public.app_settings for all using (is_pm()) with check (is_pm());

create policy profiles_select on public.profiles for select using (id = auth.uid() or is_pm());
create policy profiles_update on public.profiles for update using (is_pm()) with check (is_pm());

-- שמות בלבד, לצורך הצגת "מי דיווח" למי שרואה את הדיווחים
create view public.people as select id, full_name from public.profiles;
revoke all on public.people from anon;
grant select on public.people to authenticated;

create policy sites_select on public.sites for select
  using (is_pm() or has_site_access(id) or can_view_reports(id));
create policy sites_pm on public.sites for all using (is_pm()) with check (is_pm());

create policy site_access_select on public.site_access for select using (user_id = auth.uid() or is_pm());
create policy site_access_pm on public.site_access for all using (is_pm()) with check (is_pm());

create policy report_access_select on public.report_access for select using (user_id = auth.uid() or is_pm());
create policy report_access_pm on public.report_access for all using (is_pm()) with check (is_pm());

create policy day_sections_select on public.day_sections for select using (is_active());
create policy day_sections_pm on public.day_sections for all using (is_pm()) with check (is_pm());

create policy event_types_select on public.event_types for select using (is_active());
create policy event_types_pm on public.event_types for all using (is_pm()) with check (is_pm());

create policy suppliers_select on public.suppliers for select using (is_active());
create policy suppliers_insert on public.suppliers for insert with check (is_active());
create policy suppliers_update on public.suppliers for update using (is_pm()) with check (is_pm());

create policy events_select on public.events for select
  using (has_site_access(site_id) or can_view_reports(site_id));
create policy events_insert on public.events for insert with check (has_site_access(site_id));
create policy events_update on public.events for update
  using (has_site_access(site_id)) with check (has_site_access(site_id));

create policy attachments_select on public.attachments for select
  using (has_site_access(site_id) or can_view_reports(site_id));
create policy attachments_insert on public.attachments for insert
  with check (has_site_access(site_id) and exists (select 1 from public.events e where e.id = event_id and e.site_id = attachments.site_id));
create policy attachments_delete on public.attachments for delete
  using (is_pm() or (uploaded_by = auth.uid() and has_site_access(site_id)));

create policy day_closures_select on public.day_closures for select
  using (has_site_access(site_id) or can_view_reports(site_id));

create policy notifications_select on public.notifications for select using (user_id = auth.uid());
create policy notifications_update on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy audit_select on public.audit_log for select using (is_pm());

-- משתמש אנונימי לא מקבל כלום
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;

-- ============================================================
-- אחסון קבצים: תיקייה ראשונה בנתיב = מזהה האתר
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 15728640)
on conflict (id) do nothing;

create or replace function public.path_site(p_name text) returns uuid
language plpgsql immutable as $$
begin
  return (split_part(p_name, '/', 1))::uuid;
exception when others then
  return null;
end $$;

create policy attachments_read on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and (has_site_access(public.path_site(name)) or can_view_reports(public.path_site(name))));
create policy attachments_write on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and has_site_access(public.path_site(name)));
create policy attachments_remove on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and (is_pm() or owner_id = auth.uid()::text));
