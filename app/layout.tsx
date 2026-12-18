import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "Civic Cataloger — Citywide open data, one text away",
  description: "Search 10,722 Bay Area government datasets by text or on the web. Real numbers, cited to the city's source.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        {/* Counts real visitors for the Merry Shipmas event (one anonymous id per browser). */}
        <script defer src="https://app.merryshipmas.com/u.js" data-project="civic-cataloger"></script>
      </body>
    </html>
  );
}
