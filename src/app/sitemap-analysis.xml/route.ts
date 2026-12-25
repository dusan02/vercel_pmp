import { buildUrlsetXml, getAnalysisSitemapEntries, xmlResponse } from '@/lib/seo/sitemapData';

export const dynamic = 'force-dynamic';

export async function GET() {
  const entries = await getAnalysisSitemapEntries();
  return xmlResponse(buildUrlsetXml(entries));
}
