import { Suspense } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { SectionNavigation } from '@/components/SectionNavigation';
import { MoversSubNav } from '@/components/movers/MoversSubNav';

export default function PremarketGainersLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageHeader
        navigation={
          <Suspense fallback={null}>
            <SectionNavigation />
          </Suspense>
        }
      />
      <MoversSubNav />
      {children}
    </>
  );
}
