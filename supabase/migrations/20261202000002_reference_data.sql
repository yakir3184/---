-- ============================================================
-- נתונים ראשוניים: סעיפים, סוגי דיווח, ספקים, אתרים
-- את כל אלה מנהל הפרויקט יכול לשנות מהממשק.
-- ============================================================

insert into public.app_settings (key, value) values
  ('bootstrap_pm_emails', '[]'),
  ('default_floors',   '["מרתף -2","מרתף -1","קרקע","1","2","3","4","5","6","7","8","גג"]'),
  ('default_elements', '["כלונסאות","קורות יסוד","רפסודה","רצפה","קירות מרתף","קירות","עמודים","תקרה","מדרגות","מעליות","גג","פיתוח"]'),
  ('reminders', '{"foreman_at":"19:00","pm_at":"21:00","friday_foreman_at":"13:00","friday_pm_at":"15:00"}')
on conflict (key) do nothing;

insert into public.day_sections (key, label, sort, required) values
  ('progress',    'ביצוע',          10, true),
  ('manpower',    'כוח אדם',        20, true),
  ('concrete',    'בטון',           30, true),
  ('rebar',       'ברזל',           40, true),
  ('supply',      'אספקות',         50, true),
  ('containers',  'מכולות ופסולת',  60, true),
  ('cranes',      'מנופים וכלים',   70, true),
  ('services',    'שירותים',        80, true),
  ('inspections', 'בדיקות',         90, true),
  ('exceptions',  'חריגים',        100, true),
  ('general',     'כללי',          110, false);

-- סוגי שדות: number, text, select (כפתורים), time, date, element, floor
-- quantity: true = נספר בכמות. returned: true = כמות שהוחזרה. remember: true = ברירת מחדל מהדיווח הקודם
insert into public.event_types
  (key, label, icon, section, has_supplier, supplier_required, requires_doc, doc_label, qty_unit, qty_unit_field, qty_from_times, sort, fields) values

('concrete', 'בטון', '🚚', 'concrete', true, true, true, 'תעודת משלוח', 'מ"ק', null, false, 10, '[
  {"key":"qty","label":"כמות (מ\"ק)","type":"number","unit":"מ\"ק","required":true,"quantity":true},
  {"key":"concrete_type","label":"סוג בטון","type":"select","options":["ב-20","ב-30","ב-40","ב-50","nano","דחוס","deep ton"],"remember":true},
  {"key":"element","label":"אלמנט","type":"element","remember":true},
  {"key":"floor","label":"קומה","type":"floor","remember":true},
  {"key":"returned_qty","label":"כמות שהוחזרה (מ\"ק)","type":"number","unit":"מ\"ק","returned":true,"optional_section":"החזרה"},
  {"key":"return_reason","label":"סיבת החזרה","type":"text","show_if":"returned_qty","optional_section":"החזרה"}
]'),

('pump', 'משאבת בטון', '🏗️', 'concrete', true, true, true, 'אישור שאיבה', 'מ"ק', null, false, 20, '[
  {"key":"pumped_qty","label":"כמות שנשאבה (מ\"ק)","type":"number","unit":"מ\"ק","required":true,"quantity":true},
  {"key":"pump_length","label":"אורך משאבה (מטר)","type":"select","options":["28","32","36","42","47","52","56","62"],"allow_other":true,"remember":true},
  {"key":"extra_pipe","label":"צנרת נוספת (מטר)","type":"number","unit":"מטר"},
  {"key":"start_time","label":"שעת התחלה","type":"time"},
  {"key":"end_time","label":"שעת סיום","type":"time"}
]'),

('concrete_sample', 'דגימת בטון', '🧪', 'concrete', true, false, false, 'תעודה', 'דגימות', null, false, 30, '[
  {"key":"element","label":"אלמנט","type":"element","remember":true},
  {"key":"concrete_type","label":"סוג בטון","type":"select","options":["ב-20","ב-30","ב-40","ב-50","nano","דחוס","deep ton"],"remember":true},
  {"key":"samples","label":"מספר דגימות","type":"number","quantity":true},
  {"key":"pour_date","label":"תאריך יציקה","type":"date"}
]'),

('rebar', 'ברזל ורשתות', '🔩', 'rebar', true, true, true, 'תעודת משלוח', 'ק"ג', null, false, 40, '[
  {"key":"ribbed_kg","label":"ברזל מצולע (ק\"ג)","type":"number","unit":"ק\"ג","quantity":true},
  {"key":"mesh_kg","label":"רשתות (ק\"ג)","type":"number","unit":"ק\"ג","quantity":true},
  {"key":"stirrups_kg","label":"חישוקים (ק\"ג)","type":"number","unit":"ק\"ג","quantity":true},
  {"key":"chairs_kg","label":"כיסאות (ק\"ג)","type":"number","unit":"ק\"ג","quantity":true},
  {"key":"element","label":"אלמנט","type":"element","remember":true},
  {"key":"returned_kg","label":"כמות שהוחזרה (ק\"ג)","type":"number","unit":"ק\"ג","returned":true,"optional_section":"החזרה"}
]'),

('supply', 'אספקת חומרים', '📦', 'supply', true, true, true, 'תעודת משלוח', null, 'unit', false, 50, '[
  {"key":"items","label":"פריטים עיקריים","type":"text","required":true},
  {"key":"qty","label":"כמות","type":"number","quantity":true},
  {"key":"unit","label":"יחידה","type":"select","options":["משטחים","שקים","בלות","מ\"ר","קוב","יחידות","טון","מטר"],"default_from":"supplier_unit"}
]'),

('container', 'מכולה / פסולת', '🗑️', 'containers', true, true, true, 'תעודה', 'מכולות', null, false, 60, '[
  {"key":"action","label":"פעולה","type":"select","options":["הצבה","החלפה","פינוי"],"required":true},
  {"key":"count","label":"מספר מכולות","type":"number","default":1,"quantity":true},
  {"key":"work_order","label":"מספר הזמנת עבודה","type":"text"}
]'),

('trucks', 'משאיות עפר / פסולת', '🚛', 'containers', true, false, false, 'תעודה', 'משאיות', null, false, 70, '[
  {"key":"count","label":"מספר משאיות","type":"number","required":true,"quantity":true},
  {"key":"destination","label":"יעד","type":"select","options":["מטמנה","אתר אחר"]},
  {"key":"card","label":"על איזה כרטיס","type":"text"}
]'),

('mobile_crane', 'מנוף נייד', '🏗️', 'cranes', true, true, true, 'שטר מטען', 'שעות', null, false, 80, '[
  {"key":"tonnage","label":"טונז׳","type":"select","options":["100","150","240","פלטה"],"remember":true},
  {"key":"hours","label":"שעות","type":"number","unit":"שעות","quantity":true},
  {"key":"purpose","label":"מטרה","type":"text"}
]'),

('crane_operator', 'עגורנאי', '👷', 'cranes', true, false, false, 'תעודה', 'שעות', null, true, 90, '[
  {"key":"operator_name","label":"שם העגורנאי","type":"text","required":true,"remember":true},
  {"key":"start_time","label":"שעת התחלה","type":"time","default":"06:30"},
  {"key":"end_time","label":"שעת סיום","type":"time","default":"16:00"},
  {"key":"remark","label":"הערה קצרה","type":"select","options":["עבר בין אתרים","עבודה מלאה","חצי יום"]}
]'),

('earthworks', 'כלי עפר', '🚜', 'cranes', true, true, false, 'תעודה', 'ימים', null, false, 100, '[
  {"key":"machine","label":"כלי","type":"select","options":["מיני","בובקט","שופל","באגר","מכבש","פטיש"],"required":true},
  {"key":"days","label":"משך","type":"select","options":[{"label":"יום מלא","value":1},{"label":"חצי יום","value":0.5}],"quantity":true},
  {"key":"hours","label":"או לפי שעות","type":"number","unit":"שעות"},
  {"key":"operators","label":"מספר מפעילים","type":"number","default":1}
]'),

('drilling', 'קידוחים / עוגנים', '⛏️', 'cranes', true, true, false, 'תעודה', 'קידוחים', null, false, 110, '[
  {"key":"count","label":"מספר קידוחים","type":"number","quantity":true},
  {"key":"meters","label":"מטרים","type":"number","unit":"מטר"},
  {"key":"numbers","label":"מספרי עוגנים / כלונסאות","type":"text"},
  {"key":"operators","label":"מפעילים","type":"number"}
]'),

('generator', 'גנרטור / סולר', '⛽', 'services', true, true, true, 'תעודה', 'ליטר', null, false, 120, '[
  {"key":"liters","label":"ליטרים","type":"number","unit":"ליטר","quantity":true},
  {"key":"service","label":"טיפול","type":"select","options":["ללא","טיפול שוטף","תקלה"]}
]'),

('traffic', 'פקחי תנועה / שוטרים', '🚦', 'services', true, true, true, 'תעודה', 'פקחים', null, false, 130, '[
  {"key":"inspectors","label":"מספר פקחים","type":"number","quantity":true,"default":1},
  {"key":"arrow_cart","label":"עגלת חץ","type":"select","options":["כן","לא"]},
  {"key":"start_time","label":"שעת התחלה","type":"time"},
  {"key":"end_time","label":"שעת סיום","type":"time"}
]'),

('manpower', 'כוח אדם', '👥', 'manpower', true, false, false, 'תעודה', 'עובדים', null, false, 140, '[
  {"key":"workers","label":"מספר עובדים","type":"number","required":true,"quantity":true},
  {"key":"trade","label":"מקצוע","type":"select","options":["שלד","טפסנות","ברזלנות","בטון","חשמל","אינסטלציה","טיח","ריצוף","כללי"],"allow_other":true,"remember":true}
]'),

('progress', 'התקדמות', '📈', 'progress', false, false, false, 'תעודה', null, null, false, 150, '[
  {"key":"element","label":"אלמנט / עבודה","type":"element","required":true},
  {"key":"floor","label":"קומה / אזור","type":"floor"},
  {"key":"status","label":"סטטוס","type":"select","options":["התחיל","בביצוע","הסתיים","נעצר"],"required":true}
]'),

('inspection', 'ביקורת / בדיקה', '🔍', 'inspections', false, false, false, 'דוח ביקורת', null, null, false, 160, '[
  {"key":"inspector","label":"מי ביקר","type":"select","options":["משרד העבודה","עירייה","מהנדס ביסוס","קונסטרוקטור","בודק עגורן","חברת חשמל","מכון התקנים","אחר"],"allow_other":true,"required":true},
  {"key":"what","label":"מה נבדק","type":"text"},
  {"key":"result","label":"תוצאה","type":"select","options":["תקין","תקין עם הערות","לא תקין"]}
]'),

('general_note', 'הערה כללית', '📝', 'general', false, false, false, 'תעודה', null, null, false, 170, '[]');

-- ספקים ראשוניים
insert into public.suppliers (name, categories, default_unit) values
  ('רדימיקס',          '{concrete}',                        'מ"ק'),
  ('אביעד',            '{concrete}',                        'מ"ק'),
  ('אלמצרי',           '{pump}',                            'מ"ק'),
  ('סמיר',             '{pump}',                            'מ"ק'),
  ('סיסטם',            '{concrete_sample}',                 null),
  ('סרסור',            '{rebar,supply}',                    'ק"ג'),
  ('פרישמן',           '{supply}',                          'יחידות'),
  ('אליאב',            '{supply}',                          'יחידות'),
  ('אלקטריקט',         '{supply}',                          'יחידות'),
  ('וירט',             '{supply}',                          'יחידות'),
  ('ארכה',             '{supply}',                          'יחידות'),
  ('ג.ק ציוד',         '{supply}',                          'יחידות'),
  ('אשד',              '{supply}',                          'יחידות'),
  ('דבטק',             '{supply}',                          'יחידות'),
  ('ביטק',             '{supply}',                          'יחידות'),
  ('מיסטר פיקס',       '{supply}',                          'שקים'),
  ('ניסן חומרי בניין', '{supply}',                          'משטחים'),
  ('פומיס ישראל',      '{supply}',                          'משטחים'),
  ('אברבוך',           '{supply}',                          'יחידות'),
  ('אלוף העץ',         '{supply}',                          'יחידות'),
  ('רב בריח',          '{supply}',                          'יחידות'),
  ('גנון',             '{supply}',                          'יחידות'),
  ('אמסיס',            '{container,trucks}',                'מכולות'),
  ('תאיה',             '{mobile_crane,crane_operator}',     'שעות'),
  ('מנופי אבי',        '{mobile_crane,crane_operator}',     'שעות'),
  ('אבו עלי',          '{mobile_crane,crane_operator}',     'שעות'),
  ('גרנד קינן',        '{mobile_crane,crane_operator}',     'שעות'),
  ('מצרפי',            '{earthworks,trucks}',               'ימים'),
  ('הראל דור',         '{generator}',                       'ליטר'),
  ('דרך הצלחה',        '{traffic}',                         'פקחים'),
  ('שאלתיאל',          '{drilling}',                        'קידוחים'),
  ('ע.ע קידוחים',      '{drilling}',                        'קידוחים'),
  ('דוחובני',          '{drilling}',                        'קידוחים'),
  ('דוראר',            '{manpower}',                        'עובדים'),
  ('נאיף',             '{manpower}',                        'עובדים');

-- אתרים פעילים
insert into public.sites (name, address, city, floors, elements)
select n, a, 'רחובות',
       array(select jsonb_array_elements_text(value) from public.app_settings where key = 'default_floors'),
       array(select jsonb_array_elements_text(value) from public.app_settings where key = 'default_elements')
from (values ('מוהליבר 3', 'מוהליבר 3'), ('אלקלעי 5', 'אלקלעי 5'), ('הכרם 11', 'הכרם 11'), ('בן יהודה 15', 'בן יהודה 15')) v(n, a);
