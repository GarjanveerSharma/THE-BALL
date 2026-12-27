"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Logo } from "./Logo";

const GITHUB = process.env.NEXT_PUBLIC_GITHUB_URL;
const LINKS = [
  ["/playground", "Playground"],
  ["/runs", "Runs"],
];

export function Nav() {
  const path = usePathname();
  return (
    <header className="fixed inset-x-3 top-3 z-40 sm:inset-x-6">
      <nav aria-label="Main" className="acrylic flex h-14 items-center gap-1 rounded-2xl pl-4 pr-2">
        <Link href="/" aria-label="The Ball, home" className="mr-auto flex min-h-11 items-center text-[21px]">
          <Logo />
        </Link>
        {LINKS.map(([href, label]) => {
          const active = path.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 items-center rounded-xl px-3 hover:bg-white/10 ${active ? "bg-white/15" : ""}`}
            >
              {label}
            </Link>
          );
        })}
        {GITHUB && (
          <a href={GITHUB} className="hidden min-h-11 items-center rounded-xl px-3 hover:bg-white/10 sm:flex">
            GitHub
          </a>
        )}
      </nav>
    </header>
  );
}
