import type { Metadata, Viewport } from 'next';
import { Newsreader, Source_Sans_3 } from 'next/font/google';
import { AuthProvider } from '@/components/auth-provider';
import { NotificationsProvider } from '@/components/notifications-provider';
import { SiteHeader } from '@/components/site-header';
import { themeBootScript } from '@/lib/theme-script';
import './globals.css';

const display = Newsreader({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-display',
  display: 'swap',
});

const sans = Source_Sans_3({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-sans',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'NSM Ink – Studio tatuażu',
  description: 'System wspomagający obsługę klientów i usług studia tatuażu',
  applicationName: 'NSM Ink',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon-16.png', sizes: '16x16', type: 'image/png' },
      { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icon.png', type: 'image/png' },
    ],
    apple: [{ url: '/apple-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: {
    capable: true,
    title: 'NSM Ink',
    statusBarStyle: 'default',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#fafafa',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pl" className={`${display.variable} ${sans.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body className="overflow-x-hidden">
        <AuthProvider>
          <NotificationsProvider>
            <SiteHeader />
            {children}
          </NotificationsProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
