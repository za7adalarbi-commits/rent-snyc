import type { Metadata } from 'next';
import { IBM_Plex_Mono, IBM_Plex_Sans_Arabic } from 'next/font/google';
import './globals.css';

const ibmPlexArabic = IBM_Plex_Sans_Arabic({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-arabic',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'مزامنة المقام مع Rental Gate | Maqam – Rental Gate Inventory Sync',
  description:
    'لوحة تحكم سحابية مستضافة على Vercel وإضافة Google Chrome (Manifest V3) لمزامنة مخزون السيارات بين نظام المقام ونظام Rental Gate بدقة وأمان.',
  openGraph: {
    title: 'مزامنة المقام مع Rental Gate | Maqam – Rental Gate Inventory Sync',
    description:
      'لوحة تحكم سحابية مستضافة على Vercel وإضافة Google Chrome (Manifest V3) لمزامنة مخزون السيارات بين نظام المقام ونظام Rental Gate بدقة وأمان.',
    type: 'website',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={`${ibmPlexArabic.variable} ${ibmPlexMono.variable}`}>
      <body className="bg-slate-50 font-sans text-slate-900 antialiased selection:bg-teal-100 selection:text-teal-900">
        {children}
      </body>
    </html>
  );
}
