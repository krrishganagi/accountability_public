import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ACC",
  description: "Accountability. No excuses.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Space+Mono:ital,wght@0,400;0,700;1,400&family=Bebas+Neue&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <div className="min-h-screen flex flex-col">
          <header
            style={{ borderBottom: "1px solid var(--border)" }}
            className="px-8 py-5 flex items-center justify-between"
          >
            <span
              style={{ fontFamily: "'Bebas Neue', sans-serif" }}
              className="text-4xl tracking-widest text-[var(--accent)]"
            >
              ACC
            </span>
            <span className="text-xs text-[var(--muted)] tracking-[0.3em] uppercase">
              No excuses.
            </span>
          </header>
          <main className="flex-1">{children}</main>
          <footer
            style={{ borderTop: "1px solid var(--border)" }}
            className="px-8 py-4 text-xs text-[var(--muted)] tracking-[0.3em] uppercase"
          >
            Accountability System — Private
          </footer>
        </div>
      </body>
    </html>
  );
}