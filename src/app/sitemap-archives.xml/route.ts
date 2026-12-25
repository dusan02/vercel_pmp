import { buildUrlsetXml, getArchivesSitemapEntries, xmlResponse } from '@/lib/seo/sitemapData';

export const dynamic = 'force-dynamic';

export async function GET() {
  const entries = await getArchivesSitemapEntries();
  return xmlResponse(buildUrlsetXml(entries));
}
