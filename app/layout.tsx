import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "Civic Cataloger — Every public record, one text away",
  description: "Search 10,722 Bay Area government datasets by text or on the web. Real numbers, cited to the city's source.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
