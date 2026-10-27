"use client";

import { useEffect, useState } from "react";

// Sign-in screen artwork: a job card (checklist) with a foam spray bottle, and the rotating
// welcome messages with their dots. Purely visual apart from the dots.

/** Job-card checklist with a foam spray bottle, clouds and bubbles — brand blues + logo orange. */
export function JobCardArt({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 230" className={className} aria-hidden>
      {/* clouds / pills behind */}
      <g fill="#aec4e0" opacity="0.45">
        <rect x="18" y="78" width="120" height="22" rx="11" />
        <rect x="188" y="62" width="112" height="22" rx="11" />
        <rect x="210" y="96" width="70" height="18" rx="9" />
        <rect x="40" y="178" width="96" height="18" rx="9" />
        <circle cx="290" cy="128" r="10" />
      </g>
      {/* sparkles & bubbles */}
      <g stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity="0.85">
        <path d="M70 34 v12 M64 40 h12" />
        <path d="M262 30 v10 M257 35 h10" />
      </g>
      <g fill="none" stroke="#fff" strokeWidth="2" opacity="0.7">
        <circle cx="286" cy="168" r="7" />
        <circle cx="300" cy="150" r="4" />
        <circle cx="52" cy="140" r="5" />
      </g>

      {/* clipboard */}
      <g transform="rotate(-8 160 115)">
        <rect x="104" y="40" width="118" height="150" rx="12" fill="#193659" />
        <rect x="112" y="50" width="102" height="132" rx="7" fill="#fff" />
        <rect x="140" y="32" width="46" height="18" rx="6" fill="#7fa0ca" />
        <rect x="150" y="26" width="26" height="10" rx="5" fill="#aec4e0" />
        {/* rows: done, done, not done */}
        {[0, 1, 2].map((i) => (
          <g key={i} transform={`translate(0 ${i * 38})`}>
            {i === 2 ? (
              <path d="M124 82 l10 10 M134 82 l-10 10" stroke="#f97316" strokeWidth="3.5" strokeLinecap="round" />
            ) : (
              <path d="M123 86 l5 6 l10 -12" fill="none" stroke="#27548b" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            )}
            <rect x="146" y="80" width="56" height="5" rx="2.5" fill="#7fa0ca" />
            <rect x="146" y="90" width="40" height="5" rx="2.5" fill="#d6e2f0" />
          </g>
        ))}
      </g>

      {/* foam spray bottle */}
      <g transform="rotate(14 248 168)">
        <rect x="232" y="146" width="34" height="62" rx="9" fill="#fff" />
        <rect x="232" y="168" width="34" height="18" fill="#f97316" opacity="0.9" />
        <rect x="240" y="132" width="18" height="16" rx="3" fill="#d6e2f0" />
        <path d="M244 132 v-8 h20 l8 6 h-12 v2" fill="#7fa0ca" />
      </g>
      {/* foam puff */}
      <g fill="#fff" opacity="0.9">
        <circle cx="284" cy="112" r="6" />
        <circle cx="294" cy="104" r="4.5" />
        <circle cx="276" cy="102" r="3.5" />
      </g>
    </svg>
  );
}

const SLIDES = [
  { title: "Welcome!", text: "Quick Shine Studio — every bike, job and payment in one place." },
  { title: "Every job, tracked", text: "From foam wash to ceramic coating: who did it, when, and what was paid." },
  { title: "Cash & team, sorted", text: "Handovers, expenses, attendance and payroll — always up to date." },
];

/** "Welcome!" with two more messages that rotate, and dots to pick one. */
export function WelcomeSlides() {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setI((n) => (n + 1) % SLIDES.length), 5000);
    return () => clearInterval(t);
  }, []);
  const s = SLIDES[i];
  return (
    <div>
      <div key={i} className="auth-slide">
        <h2 className="text-3xl font-semibold tracking-tight lg:text-4xl">{s.title}</h2>
        <p className="mt-2 max-w-xs text-sm leading-relaxed text-white/80">{s.text}</p>
      </div>
      <div className="mt-6 flex gap-2.5" role="tablist" aria-label="Messages">
        {SLIDES.map((x, n) => (
          <button
            key={x.title}
            type="button"
            role="tab"
            aria-selected={n === i}
            aria-label={x.title}
            onClick={() => setI(n)}
            className={`size-2.5 rounded-full border-2 border-white transition ${n === i ? "bg-white" : "bg-transparent"}`}
          />
        ))}
      </div>
    </div>
  );
}
