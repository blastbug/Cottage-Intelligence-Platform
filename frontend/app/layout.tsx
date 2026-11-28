import type { Metadata } from "next";
import { Open_Sans } from "next/font/google";
import { Shell } from "@/components/shell";
import "./globals.css";

const openSans = Open_Sans({ subsets: ["latin"], variable: "--font-open", display: "swap" });

export const metadata: Metadata = {
  title: "My Own Cottage — SEO & AEO Intelligence Platform",
  description: "Competitor monitoring, keyword opportunity discovery and AI content strategy for Ontario prefab cottages.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={openSans.variable}>
      <body className="antialiased">
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
