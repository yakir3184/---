-- הרשאות גישה לטבלאות עבור משתמשים מחוברים.
-- בפרויקטים חדשים ב-Supabase הטבלאות לא נפתחות אוטומטית ל-API, ולכן צריך לתת הרשאה במפורש.
-- מי רואה ומשנה מה – עדיין נקבע ע"י חוקי ההרשאה (RLS) שבכל טבלה.
-- למשתמש לא מחובר (anon) לא ניתנת גישה לשום טבלה.

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on
  public.app_settings,
  public.profiles,
  public.sites,
  public.site_access,
  public.report_access,
  public.day_sections,
  public.event_types,
  public.suppliers,
  public.events,
  public.attachments,
  public.day_closures,
  public.notifications,
  public.audit_log
to authenticated, service_role;

-- התצוגה people – קריאה בלבד (כבר הוגדרה, כאן ליתר ביטחון)
grant select on public.people to authenticated, service_role;

grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;
