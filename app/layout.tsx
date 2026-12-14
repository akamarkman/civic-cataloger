import type { ReactNode } from "react";

export const metadata = { title: "Civic Cataloger", description: "A live catalog of city open data, written as AI works." };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "Georgia, 'Times New Roman', serif", background: "#f6f3ea", color: "#222" }}>{children}</body>
    </html>
  );
}
