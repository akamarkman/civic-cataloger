import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "Civic Cataloger — Heard a number at city hall? Check it by text.",
  description: "Real numbers from Bay Area city records and live 311 data, with the source. Free, no app.",
  metadataBase: new URL("https://civic-cataloger.vercel.app"),
  openGraph: {
    type: "website",
    url: "https://civic-cataloger.vercel.app",
    siteName: "Civic Cataloger",
    title: "Civic Cataloger — Heard a number at city hall? Check it by text.",
    description: "Real numbers from Bay Area city records and live 311 data, with the source. Free, no app.",
    images: [
      {
        url: "https://civic-cataloger.vercel.app/og.png",
        width: 1200,
        height: 630,
        alt: "Civic Cataloger home page: Heard a number at city hall? Check it by text.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Civic Cataloger — Heard a number at city hall? Check it by text.",
    description: "Real numbers from Bay Area city records and live 311 data, with the source. Free, no app.",
    images: ["https://civic-cataloger.vercel.app/og.png"],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        {/* Counts real visitors for the Merry Shipmas event (one anonymous id per browser). */}
        <script defer src="https://app.merryshipmas.com/u.js" data-project="civic-cataloger"></script>
        <script defer src="https://cloud.umami.is/script.js" data-website-id="5a9418af-789e-45cb-959e-a47498d5bd80"></script>
      </body>
    </html>
  );
}
