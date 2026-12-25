import { buildUrlsetXml, getCompareSitemapEntries, xmlResponse } from '@/lib/seo/sitemapData';

export const dynamic = 'force-dynamic';

export async function GET() {
  const entries = await getCompareSitemapEntries();
  return xmlResponse(buildUrlsetXml(entries));
}
