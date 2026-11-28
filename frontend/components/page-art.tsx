"use client";

import Image from "next/image";
import heroImg from "@/assets/hero-cottage.png";
import { cn } from "./ui";

/**
 * Photo thumbnail for a recommended page: a close-up crop of the cottage panorama, chosen by page type
 * (cottage, lake, glass, forest, rocks...). Position is the focal point; zoom is relative to the tile.
 */
const CROPS: Record<string, { pos: string; zoom: number; label: string }> = {
  model: { pos: "79% 38%", zoom: 2.6, label: "Model page" },
  location: { pos: "8% 46%", zoom: 1.6, label: "Location page" },
  pricing: { pos: "77% 44%", zoom: 5, label: "Pricing page" },
  comparison: { pos: "70% 36%", zoom: 2, label: "Comparison page" },
  guide: { pos: "47% 42%", zoom: 3, label: "Guide" },
  faq: { pos: "62% 64%", zoom: 3.2, label: "FAQ page" },
  process: { pos: "52% 60%", zoom: 2.2, label: "Process page" },
  other: { pos: "76% 40%", zoom: 1.7, label: "Page" },
};

export function PageArt({ pageType, className }: { pageType: string; className?: string }) {
  const c = CROPS[pageType] ?? CROPS.other;
  return (
    <span
      className={cn("relative block h-[46px] w-[66px] shrink-0 overflow-hidden rounded-lg border border-white/15 shadow-[0_4px_12px_-4px_rgba(0,0,0,0.7)]", className)}
      title={c.label}
    >
      <Image
        src={heroImg}
        alt=""
        fill
        sizes="360px"
        className="object-cover"
        style={{ objectPosition: c.pos, transform: `scale(${c.zoom})`, transformOrigin: c.pos, filter: "brightness(0.92) saturate(0.85)" }}
      />
    </span>
  );
}
