"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { NAV, isActivePath } from "@/lib/nav";

// Every page brings its own menu, so the scroll position is kept here between pages.
let scrolled = 0;

/** Every page of the app, grouped, on the left from 768 px up; a bar with one Menu button on phones. */
export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.scrollTop = scrolled;
    const link = el.querySelector<HTMLElement>("[aria-current]");
    if (link && (link.offsetTop < el.scrollTop || link.offsetTop + link.offsetHeight > el.scrollTop + el.clientHeight)) {
      el.scrollTop = link.offsetTop - el.clientHeight / 2;
    }
  }, []);

  return (
    <header className="side">
      <Link className="side-brand" href="/dashboard">
        Trading desk
      </Link>
      <button className="side-menu" aria-expanded={open} aria-controls="pages" onClick={() => setOpen(!open)}>
        Menu
      </button>
      <nav id="pages" ref={box} className={open ? "open" : undefined} aria-label="Pages" onScroll={(e) => { scrolled = e.currentTarget.scrollTop; }}>
        {NAV.map((s) => (
          <div key={s.label} role="group" aria-label={s.label}>
            {s.pages.length > 1 && <p>{s.label}</p>}
            {s.pages.map((p) => (
              <Link key={p.path} href={p.path} aria-current={isActivePath(pathname, p.path) ? "page" : undefined} onClick={() => setOpen(false)}>
                {p.label}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <button
        className="side-out"
        onClick={async () => {
          await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
          router.push("/login");
        }}
      >
        Sign out
      </button>
    </header>
  );
}
