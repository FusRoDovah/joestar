import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "joestar · job search",
  description: "Search German job listings from several sources on one page.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
