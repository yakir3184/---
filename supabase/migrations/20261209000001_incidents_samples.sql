-- ============================================================
-- שלב 2א: חריגים, תוצאות דגימות, פתיחה אוטומטית של חריגים
-- ============================================================

insert into public.app_settings (key, value) values
  -- פתיחה אוטומטית של חריג: דגימה נכשלה / דווחה כמות שהוחזרה / אירוע בלי תעודה יותר מ-X שעות
  ('auto_incidents', '{"sample_failed":true,"returned_qty":true,"missing_doc_hours":48}')
on conflict (key) do nothing;

-- שם הקטגוריה בעברית (לתוך ההתראות). הרשימה המלאה גם בקוד: lib/incidents.ts
create or replace function public.incident_category_label(p text) returns text
language sql immutable as $$
  select case p
    when 'concrete'    then 'בטון'
    when 'test_failed' then 'בדיקה נכשלה'
    when 'billing'     then 'חיוב לבדוק'
    when 'transfer'    then 'העברה בין אתרים'
    when 'breakdown'   then 'תקלה / השבתה'
    when 'weather'     then 'מזג אוויר / ביטחון'
    when 'neighbors'   then 'שכנים / עירייה / משטרה'
    when 'safety'      then 'בטיחות'
    when 'damage'      then 'נזק'
    else p end
$$;

-- ---------- חריגים ----------
create table public.incidents (
  id           uuid primary key default gen_random_uuid(),
  site_id      uuid not null references public.sites(id),
  work_date    date not null default public.israel_today(),
  category     text not null,
  description  text not null,                 -- מה קרה
  supplier_id  uuid references public.suppliers(id),
  party        text,                          -- גורם (כשזה לא ספק)
  delay_qty    numeric,                       -- כמות או שעות עיכוב
  delay_unit   text,
  est_cost     numeric,                       -- עלות משוערת בש"ח
  assignee     text,                          -- מי מטפל
  status       text not null default 'open' check (status in ('open', 'in_progress', 'closed')),
  resolution   text,                          -- "מה סוכם" – חובה בסגירה
  notes        text,
  event_id     uuid references public.events(id),  -- האירוע שממנו נפתח החריג
  auto_reason  text,                          -- נפתח אוטומטית: returned / missing_doc / sample_failed_7 / sample_failed_28
  reported_by  uuid default auth.uid() references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  closed_at    timestamptz,
  closed_by    uuid references public.profiles(id)
);
create index incidents_site_idx   on public.incidents (site_id, work_date);
create index incidents_status_idx on public.incidents (status);
create unique index incidents_auto_uq on public.incidents (event_id, auto_reason) where auto_reason is not null;

create or replace function public.incidents_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_system boolean := auth.uid() is null;
begin
  if tg_op = 'INSERT' then
    if not v_system and (select status from sites where id = new.site_id) is distinct from 'active' then
      raise exception 'האתר סגור – אי אפשר לפתוח בו חריג';
    end if;
    if not v_system and new.auto_reason is null then new.reported_by := auth.uid(); end if;
    new.created_at := now();
    if new.status = 'closed' and not v_system and not is_pm() then
      raise exception 'רק מנהל פרויקט יכול לסגור חריג';
    end if;
  else
    new.reported_by := old.reported_by;
    new.created_at  := old.created_at;
    new.auto_reason := old.auto_reason;
    if old.status = 'closed' and not v_system and not is_pm() then
      raise exception 'החריג סגור – רק מנהל פרויקט יכול לשנות אותו';
    end if;
    if new.status = 'closed' and old.status <> 'closed' and not v_system and not is_pm() then
      raise exception 'רק מנהל פרויקט יכול לסגור חריג';
    end if;
  end if;

  if new.status = 'closed' then
    if coalesce(trim(new.resolution), '') = '' then
      raise exception 'כדי לסגור חריג צריך לכתוב "מה סוכם"';
    end if;
    if tg_op = 'INSERT' or old.status <> 'closed' then
      new.closed_at := now();
      new.closed_by := auth.uid();
    end if;
  else
    new.closed_at := null;
    new.closed_by := null;
  end if;

  new.updated_at := now();
  return new;
end $$;
create trigger incidents_before_write before insert or update on public.incidents
for each row execute function public.incidents_before_write();

-- חריג חדש -> התראה לכל מנהלי הפרויקט (חוץ ממי שפתח אותו)
create or replace function public.notify_new_incident() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, kind, title, body, link)
  select p.id, 'incident',
         'חריג חדש: ' || incident_category_label(new.category),
         (select name from sites where id = new.site_id) || ' – ' || left(new.description, 120),
         '/incident/?id=' || new.id
  from profiles p
  where p.status = 'active' and p.role in ('pm', 'admin')
    and (new.auto_reason is not null or p.id is distinct from auth.uid());
  return new;
end $$;
create trigger incidents_after_insert after insert on public.incidents
for each row execute function public.notify_new_incident();

-- ---------- קבצים לחריגים: אותה טבלת קבצים, עם קישור לחריג במקום לאירוע ----------
alter table public.attachments alter column event_id drop not null;
alter table public.attachments add column incident_id uuid references public.incidents(id) on delete cascade;
alter table public.attachments add constraint attachments_owner_chk check (num_nonnulls(event_id, incident_id) = 1);
create index attachments_incident_idx on public.attachments (incident_id);

drop policy attachments_insert on public.attachments;
create policy attachments_insert on public.attachments for insert
  with check (has_site_access(site_id) and (
    exists (select 1 from public.events e where e.id = event_id and e.site_id = attachments.site_id)
    or exists (select 1 from public.incidents i where i.id = incident_id and i.site_id = attachments.site_id)));

-- ---------- תוצאות דגימות בטון (7 ו-28 יום) ----------
create table public.sample_results (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  site_id     uuid not null references public.sites(id),
  age_days    int  not null check (age_days in (7, 28)),
  result      text not null check (result in ('pass', 'fail')),
  strength    numeric,                         -- חוזק שנמדד (לא חובה)
  notes       text,
  entered_by  uuid default auth.uid() references public.profiles(id),
  entered_at  timestamptz not null default now(),
  unique (event_id, age_days)
);

create or replace function public.sample_results_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_type text; v_site uuid;
begin
  select type_key, site_id into v_type, v_site from events where id = new.event_id and deleted_at is null;
  if v_type is distinct from 'concrete_sample' then
    raise exception 'אפשר להזין תוצאה רק לדגימת בטון';
  end if;
  new.site_id := v_site;
  if auth.uid() is not null then new.entered_by := auth.uid(); end if;
  new.entered_at := now();
  return new;
end $$;
create trigger sample_results_before_write before insert or update on public.sample_results
for each row execute function public.sample_results_before_write();

-- דגימה נכשלה -> חריג "בדיקה נכשלה"
create or replace function public.sample_failed_incident() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_on boolean; e record;
begin
  if new.result <> 'fail' then return new; end if;
  select coalesce((value->>'sample_failed')::boolean, true) into v_on from app_settings where key = 'auto_incidents';
  if v_on is false then return new; end if;
  select * into e from events where id = new.event_id;
  insert into incidents (site_id, work_date, category, description, supplier_id, event_id, auto_reason, reported_by)
  values (e.site_id, israel_today(), 'test_failed',
          'דגימת בטון נכשלה בבדיקת ' || new.age_days || ' יום'
            || coalesce(' – ' || nullif(e.data->>'element', ''), '')
            || coalesce(' · ' || nullif(e.data->>'concrete_type', ''), '')
            || coalesce(' · תאריך יציקה ' || to_char((e.data->>'pour_date')::date, 'DD.MM.YY'), ''),
          e.supplier_id, e.id, 'sample_failed_' || new.age_days, auth.uid())
  on conflict do nothing;
  return new;
end $$;
create trigger sample_results_after_write after insert or update on public.sample_results
for each row execute function public.sample_failed_incident();

-- ---------- דווחה כמות שהוחזרה -> חריג ----------
create or replace function public.returned_qty_incident() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_on boolean; v_ret numeric := 0; f jsonb; t record; v_unit text;
begin
  if new.deleted_at is not null then return new; end if;
  select coalesce((value->>'returned_qty')::boolean, true) into v_on from app_settings where key = 'auto_incidents';
  if v_on is false then return new; end if;
  select * into t from event_types where key = new.type_key;
  for f in select * from jsonb_array_elements(t.fields) loop
    if coalesce((f->>'returned')::boolean, false) and (new.data->>(f->>'key')) ~ '^[0-9.]+$' then
      v_ret := v_ret + (new.data->>(f->>'key'))::numeric;
      v_unit := f->>'unit';
    end if;
  end loop;
  if v_ret <= 0 then return new; end if;
  insert into incidents (site_id, work_date, category, description, supplier_id, delay_qty, delay_unit, event_id, auto_reason, reported_by)
  values (new.site_id, new.work_date,
          case when new.type_key in ('concrete', 'pump') then 'concrete' else 'billing' end,
          t.label || ': הוחזרו ' || v_ret || coalesce(' ' || v_unit, '')
            || coalesce(' – ' || nullif(new.data->>'return_reason', ''), ''),
          new.supplier_id, v_ret, v_unit, new.id, 'returned', new.reported_by)
  on conflict do nothing;
  return new;
end $$;
create trigger events_returned_incident after insert or update on public.events
for each row execute function public.returned_qty_incident();

-- ---------- בדיקות תקופתיות: אירוע בלי תעודה יותר מ-X שעות -> חריג ----------
create or replace function public.run_auto_checks() returns int
language plpgsql security definer set search_path = public as $$
declare v_hours int; v_count int;
begin
  select (value->>'missing_doc_hours')::int into v_hours from app_settings where key = 'auto_incidents';
  if v_hours is null or v_hours <= 0 then return 0; end if;
  insert into incidents (site_id, work_date, category, description, supplier_id, event_id, auto_reason, reported_by)
  select e.site_id, e.work_date, 'billing',
         'חסרה ' || et.doc_label || ' יותר מ-' || v_hours || ' שעות: ' || et.label
           || coalesce(' – ' || s.name, '') || ' (' || to_char(e.work_date, 'DD.MM.YY') || ')',
         e.supplier_id, e.id, 'missing_doc', e.reported_by
  from events e
  join event_types et on et.key = e.type_key
  left join suppliers s on s.id = e.supplier_id
  where e.doc_required and not e.has_doc and e.deleted_at is null
    and e.created_at < now() - make_interval(hours => v_hours)
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- הרצה אוטומטית כל שעה (אם התוסף pg_cron זמין). בכל מקרה – המסך של מנהל הפרויקט מריץ את הבדיקה בכל כניסה.
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('auto-checks-hourly', '7 * * * *', 'select public.run_auto_checks()');
exception when others then
  raise notice 'pg_cron not available: %', sqlerrm;
end $$;

-- ---------- סגירת יום: סעיף "חריגים" מסומן אם נפתח חריג באותו יום ----------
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
      where e.site_id = p_site and e.work_date = p_date and e.deleted_at is null and et.section = ds.key)
    and not (ds.key = 'exceptions' and exists (
      select 1 from incidents i where i.site_id = p_site and i.work_date = p_date));

  if v_missing is not null then
    raise exception 'יש סעיפים שלא סומנו: %', v_missing;
  end if;

  insert into day_closures (site_id, work_date, kind, section_marks, acknowledged_warnings, plan_tomorrow, notes, closed_by)
  values (p_site, p_date, 'closed', coalesce(p_marks, '{}'), coalesce(p_ack, '[]'), p_plan, p_notes, auth.uid());
end $$;

-- ---------- הרשאות ----------
alter table public.incidents      enable row level security;
alter table public.sample_results enable row level security;

create policy incidents_select on public.incidents for select
  using (has_site_access(site_id) or can_view_reports(site_id));
create policy incidents_insert on public.incidents for insert with check (has_site_access(site_id));
create policy incidents_update on public.incidents for update
  using (has_site_access(site_id)) with check (has_site_access(site_id));

create policy sample_results_select on public.sample_results for select
  using (has_site_access(site_id) or can_view_reports(site_id));
create policy sample_results_insert on public.sample_results for insert
  with check (exists (select 1 from public.events e where e.id = event_id and has_site_access(e.site_id)));
create policy sample_results_update on public.sample_results for update
  using (has_site_access(site_id))
  with check (exists (select 1 from public.events e where e.id = event_id and has_site_access(e.site_id)));

grant select, insert, update on public.incidents, public.sample_results to authenticated;
grant all on public.incidents, public.sample_results to service_role;
grant execute on function public.run_auto_checks() to authenticated;
revoke execute on all functions in schema public from anon;

-- יומן שינויים
create trigger incidents_audit after insert or update or delete on public.incidents
for each row execute function public.audit_trigger();
create trigger sample_results_audit after insert or update or delete on public.sample_results
for each row execute function public.audit_trigger();
