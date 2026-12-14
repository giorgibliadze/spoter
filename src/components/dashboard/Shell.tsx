"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Crosshair,
  History,
  SlidersHorizontal,
  Target,
  ArrowUpRight,
  ShieldCheck,
  Database,
} from "lucide-react";
export default function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <>
      <header className="app-header">
        <Link href="/" className="brand">
          <span className="brand-mark">
            <Crosshair size={23} />
          </span>
          <div>
            ბურთის <strong>პროგნოზი</strong>
            <span>კომპიუტერული ხედვის სტუდია</span>
          </div>
        </Link>
        <nav>
          {[
            { href: "/", text: "ანალიზი", icon: Crosshair },
            { href: "/practice", text: "პრაქტიკა", icon: Target },
            { href: "/history", text: "ისტორია", icon: History },
            { href: "/dataset", text: "სასწავლო მონაცემები", icon: Database },
            { href: "/settings", text: "პარამეტრები", icon: SlidersHorizontal },
          ].map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={pathname === l.href ? "selected" : ""}
            >
              <l.icon size={16} />
              {l.text}
            </Link>
          ))}
        </nav>
        <span className="local-badge">
          <ShieldCheck size={15} />
          <span>ლოკალური დამუშავება</span>
          <i />
        </span>
      </header>
      {children}
      <footer className="app-footer">
        <span>ერთი ფოტო. რამდენიმე მზერა. გააზრებული შეფასება.</span>
        <span>
          მზერის შეფასება მიახლოებითია <ArrowUpRight size={12} />
        </span>
      </footer>
    </>
  );
}
