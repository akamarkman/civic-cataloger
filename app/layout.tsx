import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "Civic Cataloger — Heard a number at city hall? Check it by text.",
  description: "Real numbers from Bay Area city records and live 311 data, with the source. Free, no app.",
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
