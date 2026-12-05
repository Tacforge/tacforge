"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

const ITEMS = [["/", "Launches"], ["/create", "Create"], ["/treasury", "Treasury"], ["/docs", "How it works"], ["/faq", "FAQ"], ["/risks", "Risks"]] as const;

/** The main nav. The current page is marked once the URL is known; the prerendered shell shows the same links. */
export function Nav() {
  return (
    <Suspense fallback={<Links current={null} />}>
      <CurrentNav />
    </Suspense>
  );
}

function CurrentNav() {
  const path = usePathname();
  return <Links current={path} />;
}

function Links({ current: path }: { current: string | null }) {
  return (
    <nav aria-label="Main" className="nav">
      {ITEMS.map(([href, label]) => {
        const current = path === null ? false : href === "/" ? path === "/" || path.startsWith("/launch/") : path.startsWith(href);
        return <Link key={href} href={href} aria-current={current ? "page" : undefined}>{label}</Link>;
      })}
    </nav>
  );
}
