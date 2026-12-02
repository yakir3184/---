import type { NextConfig } from 'next';

// האפליקציה נבנית כאתר סטטי: כל הנתונים מגיעים מ-Supabase ישירות מהטלפון.
const config: NextConfig = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
};
export default config;
