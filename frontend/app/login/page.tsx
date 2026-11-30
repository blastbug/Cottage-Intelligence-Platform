import type { Metadata } from "next";
import Image from "next/image";
import { LockKeyhole } from "lucide-react";
import heroImg from "@/assets/hero-cottage.png";
import { Logo } from "@/components/scene";
import { Button, Input } from "@/components/ui";
import { idleText, safeNext } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Sign in — My Own Cottage",
  robots: { index: false, follow: false },
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** The only screen a visitor sees before entering the access password (see proxy.ts). */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const next = safeNext(first(params.next));
  const failed = first(params.error) !== undefined;
  const locked = first(params.locked) !== undefined && !failed;

  return (
    <div className="relative flex min-h-[calc(100vh/var(--app-zoom))] items-center justify-center overflow-hidden px-5 py-10">
      {/* the cottage panorama, cooled and darkened as on the dashboard hero */}
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <Image
          src={heroImg}
          alt=""
          fill
          preload
          placeholder="blur"
          sizes="100vw"
          className="object-cover object-[76%_50%]"
          style={{ filter: "saturate(0.58) contrast(1.02)" }}
        />
        <div className="absolute inset-0 mix-blend-multiply" style={{ background: "rgba(40, 90, 170, 0.36)" }} />
        <div
          className="absolute inset-0"
          style={{ background: "linear-gradient(180deg, rgba(1,18,32,0.5) 0%, rgba(1,18,32,0.62) 50%, rgba(1,18,32,0.92) 100%)" }}
        />
      </div>

      <main className="glass relative w-full max-w-[430px] px-8 pt-8 pb-7">
        <div className="flex items-center gap-3">
          <Logo className="size-[52px] shrink-0" />
          <div className="leading-tight">
            <div className="text-[19px] font-bold tracking-[-0.01em] text-white">My Own Cottage</div>
            <div className="mt-1 text-[11.5px] font-medium text-[#dbe4ec]">AI Growth Intelligence Platform</div>
          </div>
        </div>

        <h1 className="mt-7 text-[26px] leading-tight font-bold tracking-[-0.01em] text-white">{locked ? "Dashboard locked" : "Private preview"}</h1>
        <p className="mt-2 text-[14.5px] leading-relaxed text-[#dbe4ec]">
          {locked
            ? `It locks after ${idleText()} without activity. Enter the access password to carry on where you were.`
            : "This dashboard is shared by invitation. Enter the access password to open it."}
        </p>

        <form method="post" action="/auth/login" className="mt-6">
          <input type="hidden" name="next" value={next} />
          <label htmlFor="password" className="mb-1.5 block text-sm font-semibold text-white">
            Access password
          </label>
          <div className="relative">
            <LockKeyhole className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-[#aab9ca]" aria-hidden />
            <Input
              id="password"
              name="password"
              type="password"
              required
              autoFocus
              autoComplete="current-password"
              aria-invalid={failed || undefined}
              aria-describedby={failed ? "password-error" : undefined}
              className="h-11 bg-[rgba(8,22,38,0.55)] pr-3 pl-10 text-[15px]"
            />
          </div>
          {failed && (
            <p id="password-error" role="alert" className="mt-2 text-sm font-semibold text-critical-ink">
              That password isn&apos;t right. Check it and try again.
            </p>
          )}
          <Button type="submit" className="mt-5 h-11 w-full text-[15px]">
            Open dashboard
          </Button>
        </form>

        <p className="mt-6 border-t border-white/[0.12] pt-4 text-xs leading-relaxed text-[#aab9ca]">
          Growth intelligence for prefab &amp; cottage homes. Ask the person who sent you this link for the password.
        </p>
      </main>
    </div>
  );
}
