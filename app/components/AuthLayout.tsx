import type { ReactNode } from "react";
import { JobCardArt, WelcomeSlides } from "./AuthArt";

/**
 * Sign-in / setup screens: soft light-blue page with floating foam bubbles and a two-panel
 * card — brand-blue welcome side (logo, illustration, rotating messages) and a white form side.
 * On phones the blue side becomes a compact header above the form.
 */
export default function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-linear-to-br from-brand-50 via-brand-100 to-brand-200 sm:p-6">
      {/* floating foam bubbles */}
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <span className="auth-bubble absolute -left-10 top-[12%] size-40 rounded-full bg-brand-400/25 blur-2xl" />
        <span className="auth-bubble absolute left-[28%] top-[4%] size-16 rounded-full bg-brand-500/30 blur-md [animation-delay:-4s]" />
        <span className="auth-bubble absolute right-[6%] top-[8%] size-28 rounded-full bg-white/60 blur-xl [animation-delay:-8s]" />
        <span className="auth-bubble absolute -right-16 bottom-[10%] size-56 rounded-full bg-brand-400/20 blur-3xl [animation-delay:-2s]" />
        <span className="auth-bubble absolute bottom-[6%] left-[8%] size-24 rounded-full bg-brand-300/40 blur-xl [animation-delay:-6s]" />
        <span className="auth-bubble absolute bottom-[30%] right-[30%] size-10 rounded-full bg-brand-500/20 blur-sm [animation-delay:-10s]" />
      </div>

      <div className="relative grid min-h-dvh w-full overflow-hidden bg-white sm:min-h-0 sm:max-w-4xl sm:rounded-3xl sm:shadow-2xl sm:shadow-brand-900/20 lg:grid-cols-2">
        {/* Brand side */}
        <div className="relative flex flex-col overflow-hidden bg-linear-to-br from-brand-500 via-brand-600 to-brand-700 px-7 pb-10 pt-[calc(1.75rem+env(safe-area-inset-top))] text-white sm:px-10 lg:py-10">
          <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-white/5" aria-hidden />
          <div className="pointer-events-none absolute -bottom-24 -left-10 size-64 rounded-full bg-white/5" aria-hidden />
          <div className="relative flex items-center gap-3">
            <span className="rounded-xl bg-white p-1.5 shadow-md shadow-brand-900/20">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.svg" alt="" width={48} height={32} className="h-8 w-auto" />
            </span>
            <span className="text-xl font-semibold tracking-tight">Quick Shine</span>
          </div>
          <JobCardArt className="relative mx-auto my-6 w-full max-w-xs max-lg:hidden" />
          <div className="relative mt-6 lg:mt-auto">
            <WelcomeSlides />
          </div>
        </div>

        {/* Form side */}
        <div className="auth-form relative -mt-5 flex flex-col justify-center rounded-t-3xl bg-white px-7 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-8 sm:px-12 lg:mt-0 lg:rounded-none lg:py-14">
          <h1 className="text-3xl font-semibold tracking-tight text-brand-600">{title}</h1>
          <p className="mb-7 mt-2 text-sm text-slate-500">{subtitle}</p>
          {children}
        </div>
      </div>
    </div>
  );
}
