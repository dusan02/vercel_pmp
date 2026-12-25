import { buildSitemapIndexXml, xmlResponse } from '@/lib/seo/sitemapData';

export const dynamic = 'force-dynamic';

export async function GET() {
  return xmlResponse(buildSitemapIndexXml());
}
