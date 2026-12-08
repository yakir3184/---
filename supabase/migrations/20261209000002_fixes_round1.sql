-- ============================================================
-- סבב תיקונים 1 (FIXES.md סעיפים 1–36)
-- יכולות חדשות בהגדרת שדות:
--   "multi": true              – בחירה מרובה (הערך נשמר כרשימה)
--   "display": "list"          – רשימה נפתחת במקום כפתורים
--   "extra_options": [...]     – אפשרויות נוספות לשדה קומה/מפלס
--   "type": "group"            – כמה שורות באותו דיווח (פריטים / קבלנים / כלים), עם "fields" משלו
--   "type": "supplier"         – בחירת ספק בתוך שורה (לפי "category")
--   "show_if": {"field":"x","in":[...]} – שדה שמופיע רק כשבשדה אחר נבחר ערך מסוים
--   "min": "07:00" / "round_up": 15     – כללי שעות (לא לפני 07:00, עיגול למעלה לרבע שעה)
--   "qty_map" + "qty_alt_field"         – המרת "יום מלא / חצי יום / שעות" לכמות
-- ============================================================

-- ---------- בטון (1–4) ----------
update public.event_types set requires_doc = false, fields = '[
  {"key":"qty","label":"כמות (מ\"ק)","type":"number","unit":"מ\"ק","required":true,"quantity":true},
  {"key":"concrete_type","label":"סוג בטון","type":"select","options":["ב-20","ב-30","ב-40","ב-50","nano","deep ton"],"remember":true},
  {"key":"aggregate","label":"אגרגט","type":"select","options":["עד\"ש","לל\"פ","דחוס"],"remember":true},
  {"key":"additives","label":"מוספים","type":"select","multi":true,"options":["זייפקס","מזרז","מעכב"],"allow_other":true,"other_label":"עוד +"},
  {"key":"element","label":"אלמנט","type":"element","multi":true,"remember":true},
  {"key":"floor","label":"קומה","type":"floor","remember":true},
  {"key":"returned_qty","label":"כמות שהוחזרה (מ\"ק)","type":"number","unit":"מ\"ק","returned":true,"optional_section":"החזרה"},
  {"key":"return_reason","label":"סיבת החזרה","type":"text","show_if":"returned_qty","optional_section":"החזרה"}
]' where key = 'concrete';

-- ---------- משאבה (5) ----------
update public.event_types set fields = '[
  {"key":"pumped_qty","label":"כמות שנשאבה (מ\"ק)","type":"number","unit":"מ\"ק","required":true,"quantity":true},
  {"key":"pump_length","label":"אורך משאבה (מטר)","type":"select","options":["24","36","48","56","64","72","מייקו"],"allow_other":true,"remember":true},
  {"key":"extra_pipe","label":"צנרת נוספת (מטר)","type":"number","unit":"מטר"},
  {"key":"start_time","label":"שעת התחלה","type":"time"},
  {"key":"end_time","label":"שעת סיום","type":"time"}
]' where key = 'pump';

-- ---------- דגימת בטון (6–9) ----------
update public.event_types set fields = '[
  {"key":"taken","label":"דגימה","type":"select","options":["נלקחה דגימה","לא נלקחה דגימה"],"required":true,"default":"נלקחה דגימה"},
  {"key":"not_taken_reason","label":"למה לא נלקחה דגימה?","type":"text","required":true,"show_if":{"field":"taken","in":["לא נלקחה דגימה"]}},
  {"key":"element","label":"אלמנט","type":"select","options":["ביסוס ממ\"ד","תשתית ממ\"ד רצפה","תשתית ממ\"ד קירות","רצפת ממ\"ד","קירות ממ\"ד","תקרת ממ\"ד"],"allow_other":true,"remember":true},
  {"key":"floor","label":"מפלס","type":"floor","remember":true},
  {"key":"concrete_type","label":"סוג בטון","type":"select","options":["ב-20","ב-30","ב-40","ב-50","nano","deep ton"],"remember":true},
  {"key":"samples","label":"מספר דגימות","type":"number","quantity":true,"show_if":{"field":"taken","in":["נלקחה דגימה"]}}
]' where key = 'concrete_sample';

-- ---------- ברזל (10–12) ----------
update public.event_types set fields = '[
  {"key":"weight_kg","label":"משקל לפי תעודת משלוח (ק\"ג)","type":"number","unit":"ק\"ג","required":true,"quantity":true},
  {"key":"floor","label":"מפלס","type":"floor","remember":true},
  {"key":"element","label":"אלמנט","type":"select","multi":true,"options":["כלונסאות","קורת ראש","חומות היקפיות","פלטות ביסוס","עמודים","גרעין","תשתית ממ\"ד","קורות","ממ\"ד","תקרה","פיתוח"],"allow_other":true},
  {"key":"returned_kg","label":"כמות שהוחזרה (ק\"ג)","type":"number","unit":"ק\"ג","returned":true,"optional_section":"החזרה"}
]' where key = 'rebar';

-- ---------- אספקת חומרים (13–14): כמה פריטים בדיווח אחד ----------
update public.event_types set qty_unit = null, qty_unit_field = null, fields = '[
  {"key":"items","label":"פריטים","type":"group","add_label":"＋ פריט נוסף","row_label":"פריט","lines":true,"required":true,"fields":[
    {"key":"item","label":"פריט","type":"text","required":true},
    {"key":"qty","label":"כמות","type":"number","quantity":true},
    {"key":"unit","label":"יחידה","type":"select","options":["משטחים","שקים","בלות","מ\"ר","קוב","יחידות","טון","מטר"],"allow_other":true,"default_from":"supplier_unit","unit_of_row":true}
  ]}
]' where key = 'supply';

-- ---------- מכולה (15) ----------
update public.event_types set fields = '[
  {"key":"action","label":"פעולה","type":"select","options":["הצבה","החלפה","פינוי"],"required":true},
  {"key":"count","label":"מספר מכולות","type":"number","default":1,"quantity":true}
]' where key = 'container';

-- ---------- משאיות (16–17) ----------
update public.event_types set fields = '[
  {"key":"count","label":"מספר משאיות","type":"number","required":true,"quantity":true},
  {"key":"disposal_type","label":"סוג פינוי","type":"select","options":["עפר","פסולת","גזם"],"allow_other":true,"required":true},
  {"key":"destination","label":"יעד","type":"select","options":["מטמנה","אתר אחר"]},
  {"key":"card","label":"על איזה כרטיס","type":"text"}
]' where key = 'trucks';

-- ---------- מנוף נייד (18–19): שעות משעה עד שעה, או "יום עבודה" ----------
update public.event_types set qty_unit = 'שעות', qty_from_times = true, fields = '[
  {"key":"tonnage","label":"טונז׳","type":"select","options":["100","150","215","240","פלטה"],"allow_other":true,"remember":true},
  {"key":"mode","label":"משך","type":"select","options":["לפי שעות","יום עבודה"],"required":true,"default":"לפי שעות"},
  {"key":"start_time","label":"משעה","type":"time","required":true,"show_if":{"field":"mode","in":["לפי שעות"]}},
  {"key":"end_time","label":"עד שעה","type":"time","required":true,"show_if":{"field":"mode","in":["לפי שעות"]}},
  {"key":"purpose","label":"מטרה","type":"text"}
]' where key = 'mobile_crane';

-- ---------- עגורנאי (20–21) ----------
update public.event_types set fields = '[
  {"key":"operator_name","label":"שם העגורנאי","type":"text","required":true,"remember":true},
  {"key":"start_time","label":"שעת התחלה","type":"time","default":"07:00"},
  {"key":"end_time","label":"שעת סיום","type":"time","default":"17:00"}
]' where key = 'crane_operator';

-- ---------- כלי צמ"ה (23–27): כמה כלים, לכל כלי משך משלו ----------
update public.event_types set label = 'כלי צמ"ה', qty_unit = 'ימים', fields = '[
  {"key":"machines","label":"כלים","type":"group","add_label":"＋ כלי נוסף","row_label":"כלי","lines":true,"required":true,"fields":[
    {"key":"machine","label":"כלי","type":"select","required":true,"options":["מיני קטן","מיני גדול","מכבש","בובקט גלגלים","בובקט זחל","שופל","באגר קטן","באגר גדול"]},
    {"key":"attachment","label":"תוספת","type":"select","multi":true,"options":["פטיש"],"show_if":{"field":"machine","in":["מיני קטן","מיני גדול"]}},
    {"key":"attachment_b","label":"תוספת","type":"select","multi":true,"options":["מטאטא"],"show_if":{"field":"machine","in":["בובקט גלגלים","בובקט זחל"]}},
    {"key":"duration","label":"משך","type":"select","required":true,"options":["יום מלא","חצי יום","לפי שעות"],"default":"יום מלא","quantity":true,"qty_map":{"יום מלא":1,"חצי יום":0.5},"qty_alt_field":"hours","qty_alt_unit":"שעות"},
    {"key":"hours","label":"שעות","type":"number","unit":"שעות","show_if":{"field":"duration","in":["לפי שעות"]}}
  ]},
  {"key":"operators","label":"מספר מפעילים","type":"number","default":1}
]' where key = 'earthworks';

-- ---------- קידוחים (28–29) ----------
update public.event_types set fields = '[
  {"key":"count","label":"מספר קידוחים","type":"number","required":true,"quantity":true},
  {"key":"meters","label":"סה\"כ מטרים","type":"number","unit":"מטר"},
  {"key":"numbers","label":"מספרי עוגנים / כלונסאות","type":"text"},
  {"key":"operators","label":"מפעילים","type":"number"}
]' where key = 'drilling';

-- ---------- כוח אדם -> קבלני משנה (30–31): כמה קבלנים בדיווח אחד ----------
update public.event_types set label = 'קבלני משנה', has_supplier = false, supplier_required = false, fields = '[
  {"key":"contractors","label":"קבלני משנה","type":"group","add_label":"＋ קבלן נוסף","row_label":"קבלן","lines":true,"required":true,"fields":[
    {"key":"supplier_id","label":"קבלן","type":"supplier","category":"manpower","required":true},
    {"key":"workers","label":"מספר עובדים","type":"number","unit":"עובדים","required":true,"quantity":true},
    {"key":"trade","label":"מקצוע","type":"select","options":["שלד","טפסנות","ברזלנות","בטון","חשמל","אינסטלציה","טיח","ריצוף","כללי"],"allow_other":true}
  ]}
]' where key = 'manpower';
update public.day_sections set label = 'קבלני משנה ועובדים' where key = 'manpower';

-- ---------- התקדמות (32–33) ----------
update public.event_types set fields = '[
  {"key":"location","label":"מיקום / מפלס","type":"floor","multi":true,"required":true,"extra_options":["חזית צפונית","חזית דרומית","חזית מערבית","חזית מזרחית","מדרגות","גג","מרתף","פיתוח","מסתורי כביסה"]},
  {"key":"work_type","label":"סוג העבודה","type":"select","multi":true,"display":"list","required":true,"allow_other":true,"options":["שלד","מחיצות פנים","חשמל","אינסטלציה","משקופים עיוורים","משקופים רב בריח","תשתית מיזוג","הכנות לטיח","טיח","שומשום","ריצוף","גבס","שפכטל צבע","אלומיניום","איטום","דוודים","סולרית","התקנות","דלתות פנים","מעקות","מסגרות פח"]},
  {"key":"status","label":"סטטוס","type":"select","options":["התחיל","בביצוע","הסתיים","נעצר"],"required":true}
]' where key = 'progress';

-- ---------- דיווח חדש: סרי לנקה (34–36) ----------
insert into public.event_types (key, label, icon, section, has_supplier, supplier_required, requires_doc, doc_label, qty_unit, qty_from_times, sort, fields)
values ('srilanka', 'סרי לנקה', '🧑‍🔧', 'manpower', false, false, false, 'תעודה', 'שעות', true, 145, '[
  {"key":"worker","label":"עובד","type":"select","options":["גונה","טושרה"],"allow_other":true,"required":true},
  {"key":"start_time","label":"משעה","type":"time","required":true,"default":"07:00","min":"07:00"},
  {"key":"end_time","label":"עד שעה","type":"time","required":true,"round_up":15}
]')
on conflict (key) do nothing;

-- אותו עובד לא ידווח פעמיים באותו יום (גם לא באתר אחר)
create or replace function public.srilanka_unique_worker() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_site text;
begin
  if new.type_key <> 'srilanka' or new.deleted_at is not null then return new; end if;
  select s.name into v_site
  from events e join sites s on s.id = e.site_id
  where e.type_key = 'srilanka' and e.deleted_at is null and e.id <> new.id
    and e.work_date = new.work_date
    and lower(trim(e.data->>'worker')) = lower(trim(new.data->>'worker'))
  limit 1;
  if v_site is not null then
    raise exception 'העובד % כבר דווח היום באתר %', new.data->>'worker', v_site;
  end if;
  return new;
end $$;
create trigger events_srilanka_unique before insert or update on public.events
for each row execute function public.srilanka_unique_worker();

-- ---------- ספקים (16, 20) ----------
-- משאיות: מצרפי בלבד (אמסיס נשאר למכולות)
update public.suppliers set categories = array_remove(categories, 'trucks') where name = 'אמסיס';
-- עגורנאי: רק אבו יחיא (חברות המנופים נשארות במנוף נייד)
update public.suppliers set categories = array_remove(categories, 'crane_operator') where 'crane_operator' = any(categories);
insert into public.suppliers (name, categories, default_unit) values ('אבו יחיא', '{crane_operator}', 'שעות')
on conflict do nothing;
