import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Stjarna — Gaia DR4 Orbit Candidates",
  description:
    "Inspect Gaia DR4 orbit candidates, alternative radial velocity fits, verification checks and research draft decisions.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen antialiased selection:bg-sky-500/30 selection:text-sky-100">
        {children}
      </body>
    </html>
  );
}
