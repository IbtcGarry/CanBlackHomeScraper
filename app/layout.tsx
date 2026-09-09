import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CanBlackHomeScraper",
  description: "Everything due across Canvas, Blackboard, and Gradescope — one calendar.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
