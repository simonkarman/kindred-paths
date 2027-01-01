import type { Metadata } from 'next';
import { assetPath } from '@/lib/asset-path';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Kindred Paths',
    template: '%s - Kindred Paths',
  },
  icons: {
    icon: [
      { url: assetPath('/favicon-32.png'), type: 'image/png', sizes: '32x32' },
      { url: assetPath('/icon.svg'), type: 'image/svg+xml', sizes: 'any' },
    ],
    apple: assetPath('/apple-touch-icon.png'),
  },
  description: 'Kindred Paths v2 — card overview',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased bg-canvas text-ink">
        {children}
      </body>
    </html>
  );
}
