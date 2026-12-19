import React from 'react';
import { ExternalLink, Globe } from 'lucide-react';
import { getSafeSocialEntries, type SocialPlatform } from '../lib/socialLinks';
import type { SocialLinks } from '../types/database';

interface SocialLinksBarProps {
  links?: SocialLinks | null;
  className?: string;
}

function SocialIcon({ platform }: { platform: SocialPlatform }) {
  switch (platform) {
    case 'facebook':
      return (
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true">
          <path d="M13.5 21v-7.5h2.5l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2.3H8v3h2.5V21h3z" />
        </svg>
      );
    case 'instagram':
      return (
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 fill-none stroke-current" strokeWidth="2" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1" className="fill-current stroke-none" />
        </svg>
      );
    case 'tiktok':
      return (
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true">
          <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 0 0-.79-.05 6.34 6.34 0 0 0-6.34 6.34 6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.33-6.34V8.69a8.18 8.18 0 0 0 4.78 1.52V6.75a4.85 4.85 0 0 1-1.01-.06z" />
        </svg>
      );
    case 'threads':
      return (
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 fill-none stroke-current" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M19 12a7 7 0 1 0-2.6 5.45" />
          <path d="M15.2 12.2c0 2.1-1.3 3.4-3.2 3.4-1.7 0-2.9-1.1-2.9-2.7 0-1.7 1.3-2.7 3.2-2.7 1.1 0 2 .2 2.9.6 0-2.3-.9-3.6-2.9-3.6-1.4 0-2.4.6-2.9 1.6" />
          <path d="M15.2 10.8v2.2c0 1.3.7 2 1.7 2 1.2 0 2.1-1.1 2.1-3" />
        </svg>
      );
    case 'github':
      return (
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true">
          <path d="M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.35 6.84 9.7.5.1.68-.22.68-.48 0-.24-.01-.87-.01-1.71-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.05 1.53 1.05.9 1.57 2.35 1.12 2.92.85.09-.66.35-1.12.63-1.37-2.22-.26-4.55-1.13-4.55-5.05 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05A9.38 9.38 0 0 1 12 6.84c.85 0 1.71.12 2.51.35 1.91-1.32 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.79-4.57 5.04.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.81 0 .27.18.59.69.48A10.02 10.02 0 0 0 22 12.23C22 6.58 17.52 2 12 2z" />
        </svg>
      );
    case 'website':
    default:
      return <Globe className="h-3.5 w-3.5 shrink-0" />;
  }
}

export const SocialLinksBar: React.FC<SocialLinksBarProps> = ({ links, className = '' }) => {
  const entries = getSafeSocialEntries(links);
  if (entries.length === 0) return null;

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {entries.map((item) => (
        <a
          key={item.key}
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          title={`${item.label}: ${item.url}`}
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-slate-50/90 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/80 hover:text-indigo-700 dark:border-white/10 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-indigo-500/50 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300 sour:border-violet-300/80 sour:bg-violet-50/80 sour:text-violet-900 sour:hover:bg-violet-100 guts:border-purple-800/80 guts:bg-purple-950/60 guts:text-purple-100 guts:hover:border-rose-500/50 love:border-pink-200 love:bg-pink-50/80 love:text-rose-900 love:hover:border-pink-300 love:hover:bg-pink-100/80"
        >
          <SocialIcon platform={item.key} />
          <span className="max-w-[140px] truncate">{item.displayText}</span>
          <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-50" />
        </a>
      ))}
    </div>
  );
};
