import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PropsWithChildren, useMemo } from 'react';
import { useAuth } from '@/providers/AuthProvider';

export default function QueryProvider({ children }: PropsWithChildren) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;

  // Give each signed-in identity a fresh query cache. Previously a global
  // QueryClient could display another account's cached profile/messages after
  // logout or account switching.
  const client = useMemo(() => new QueryClient(), [userId]);

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
