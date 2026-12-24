
'use client';

import { SessionProvider } from 'next-auth/react';
import { usePathname } from 'next/navigation';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isEmbed = pathname?.startsWith('/embed/') ?? false;

  // Embedded iframe widgets never use user auth — passing session={null} with
  // refetchInterval={0} stops iframes from spamming /api/auth/session.
  if (isEmbed) {
    return (
      <SessionProvider session={null} refetchInterval={0} refetchOnWindowFocus={false} basePath="/api/auth">
        {children}
      </SessionProvider>
    );
  }

  return (
    <SessionProvider
      refetchOnWindowFocus={false}
      refetchWhenOffline={false}
      basePath="/api/auth"
    >
      {children}
    </SessionProvider>
  );
}
