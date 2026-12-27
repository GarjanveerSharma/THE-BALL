import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/onest";
import "@fontsource-variable/unbounded";
import "./globals.css";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { Nav } from "@/components/ui/Nav";

export const metadata: Metadata = {
  title: { default: "The Ball: evolve faster C++", template: "%s | The Ball" },
  description:
    "Give The Ball a C++ program. AI writes faster versions, and real tests and benchmarks pick the best.",
};

export const viewport: Viewport = { themeColor: "#10252d" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#main" className="btn btn-main fixed left-4 top-4 z-50 not-focus:sr-only">
          Skip to content
        </a>
        <Nav />
        <main id="main">{children}</main>
      </body>
    </html>
  );
}
