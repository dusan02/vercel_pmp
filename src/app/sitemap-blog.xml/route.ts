import { buildUrlsetXml, getBlogSitemapEntries, xmlResponse } from '@/lib/seo/sitemapData';

export const dynamic = 'force-dynamic';

export async function GET() {
  const entries = await getBlogSitemapEntries();
  return xmlResponse(buildUrlsetXml(entries));
}
