import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AuthProvider } from '@/components/providers/auth-provider';
import { themeInitScript, ThemeProvider } from '@/components/providers/theme-provider';
import { ToastProvider } from '@/components/providers/toast-provider';
import { ServiceWorkerRegistration } from '@/components/shell/service-worker-registration';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Progress Graph', template: '%s · Progress Graph' },
  description: 'Weighted goals, momentum, nutrition and body tracking in one calm graph.',
  applicationName: 'Progress Graph',
  appleWebApp: { capable: true, title: 'Progress Graph', statusBarStyle: 'default' },
  icons: { icon: '/icon-512.png', apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#000000' },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-dvh bg-canvas text-ink">
        <ServiceWorkerRegistration />
        <ThemeProvider>
          <ToastProvider>
            <AuthProvider>{children}</AuthProvider>
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
