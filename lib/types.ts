export type Role = 'foreman' | 'pm' | 'admin';
export type UserStatus = 'pending' | 'active' | 'rejected' | 'blocked';

export interface Profile {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  role: Role;
  status: UserStatus;
  created_at: string;
}

export interface Site {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  start_date: string | null;
  end_date: string | null;
  status: 'active' | 'closed';
  floors: string[];
  elements: string[];
  closed_at: string | null;
  image_path?: string | null;
}

export interface SiteAccess {
  id: string;
  user_id: string;
  site_id: string;
  valid_from: string | null;
  valid_until: string | null;
}

export interface ReportAccess {
  id: string;
  user_id: string;
  site_id: string | null;
  can_export: boolean;
}

export type FieldOption = string | { label: string; value: string | number };

export type ShowIf = string | { field: string; in: (string | number)[] };

export interface FieldDef {
  key: string;
  label: string;
  type: 'number' | 'text' | 'select' | 'time' | 'date' | 'element' | 'floor' | 'group' | 'supplier';
  options?: FieldOption[];
  unit?: string;
  required?: boolean;
  quantity?: boolean;
  returned?: boolean;
  show_if?: ShowIf;
  remember?: boolean;
  default?: string | number;
  allow_other?: boolean;
  other_label?: string;
  optional_section?: string;
  default_from?: 'supplier_unit';
  /** בחירה מרובה – הערך נשמר כרשימה */
  multi?: boolean;
  /** רשימה נפתחת במקום כפתורים */
  display?: 'list';
  /** אפשרויות נוספות לשדה קומה/מפלס */
  extra_options?: string[];
  /** שדה קבוצה: השדות של כל שורה */
  fields?: FieldDef[];
  add_label?: string;
  row_label?: string;
  /** כל שורה בקבוצה היא שורה נפרדת בדוחות */
  lines?: boolean;
  /** שדה ספק בתוך שורה: מאיזו קטגוריה */
  category?: string;
  /** שדה היחידה של השורה */
  unit_of_row?: boolean;
  /** המרת בחירה לכמות: {"יום מלא":1} ; אחרת – מהשדה qty_alt_field */
  qty_map?: Record<string, number>;
  qty_alt_field?: string;
  qty_alt_unit?: string;
  /** שעה: לא לפני (HH:MM) / עיגול למעלה בדקות */
  min?: string;
  round_up?: number;
}

export interface EventType {
  key: string;
  label: string;
  icon: string | null;
  section: string;
  has_supplier: boolean;
  supplier_required: boolean;
  requires_doc: boolean;
  doc_label: string;
  qty_unit: string | null;
  qty_unit_field: string | null;
  qty_from_times: boolean;
  fields: FieldDef[];
  sort: number;
  active: boolean;
}

export interface DaySection {
  key: string;
  label: string;
  sort: number;
  required: boolean;
}

export interface Supplier {
  id: string;
  name: string;
  categories: string[];
  default_unit: string | null;
  phone: string | null;
  active: boolean;
  status: 'approved' | 'pending' | 'merged';
  merged_into: string | null;
  created_by: string | null;
  created_at: string;
}

export type DocStatus = 'ok' | 'invalid' | 'missing_items' | 'returned';

export interface EventRow {
  id: string;
  site_id: string;
  work_date: string;
  event_time: string;
  type_key: string;
  supplier_id: string | null;
  data: Record<string, unknown>;
  notes: string | null;
  doc_required: boolean;
  has_doc: boolean;
  doc_number: string | null;
  doc_signed_by: string | null;
  doc_status: DocStatus | null;
  is_late: boolean;
  is_amended: boolean;
  amendment_reason: string | null;
  reported_by: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Attachment {
  id: string;
  event_id: string | null;
  incident_id: string | null;
  site_id: string;
  kind: 'doc' | 'photo';
  storage_path: string;
  mime: string | null;
  created_at: string;
}

export interface DayClosure {
  site_id: string;
  work_date: string;
  kind: 'closed' | 'site_closed';
  site_closed_reason: string | null;
  section_marks: Record<string, string>;
  plan_tomorrow: string | null;
  notes: string | null;
  closed_by: string | null;
  closed_at: string;
}

export interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  created_at: string;
  read_at: string | null;
}

export const DOC_STATUS_LABELS: Record<DocStatus, string> = {
  ok: 'תקין',
  invalid: 'לא תקין',
  missing_items: 'חסר',
  returned: 'הוחזר',
};

export type IncidentStatus = 'open' | 'in_progress' | 'closed';

export interface Incident {
  id: string;
  site_id: string;
  work_date: string;
  category: string;
  description: string;
  supplier_id: string | null;
  party: string | null;
  delay_qty: number | null;
  delay_unit: string | null;
  est_cost: number | null;
  assignee: string | null;
  status: IncidentStatus;
  resolution: string | null;
  notes: string | null;
  event_id: string | null;
  auto_reason: string | null;
  reported_by: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  closed_by: string | null;
}

export interface SampleResult {
  id: string;
  event_id: string;
  site_id: string;
  age_days: 7 | 28;
  result: 'pass' | 'fail';
  strength: number | null;
  notes: string | null;
  entered_by: string | null;
  entered_at: string;
}
