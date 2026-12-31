import React from 'react';
import { MathChemRenderer } from '../MathChemRenderer';

export interface OptionVisualContentProps {
  content: string;
  imageUrl?: string | null;
  alt: string;
  imgClassName?: string;
  eager?: boolean;
}

export const OptionVisualContent: React.FC<OptionVisualContentProps> = ({
  content,
  imageUrl,
  alt,
  imgClassName = 'mx-auto block max-h-40 w-full rounded-lg border border-slate-200/80 bg-white object-contain p-1 dark:border-slate-700/80 print:max-h-36 print:border-slate-300',
  eager = false,
}) => {
  const cleanUrl = typeof imageUrl === 'string' ? imageUrl.trim() : '';
  if (cleanUrl) {
    return (
      <img
        src={cleanUrl}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        className={imgClassName}
      />
    );
  }
  return <MathChemRenderer content={content} inline className="w-full" />;
};
