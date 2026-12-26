import localFont from 'next/font/local';

// Self-hosted variable font (OFL, app/fonts); see app/layout.js. Defined once, because
// both the pages and the sign-in box beside them use it.
export const archivo = localFont({
  src: './fonts/archivo-latin-wght-normal.woff2',
  weight: '100 900',
  variable: '--font-archivo',
  display: 'swap',
});
