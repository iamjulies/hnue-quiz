import React, { useEffect, useRef, useState } from 'react';

interface ClampedNumberInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'value' | 'onChange' | 'type' | 'min' | 'max'
  > {
  value: number;
  onChangeValue: (next: number) => void;
  min: number;
  max: number;
  fallbackValue?: number;
}

export const ClampedNumberInput: React.FC<ClampedNumberInputProps> = ({
  value,
  onChangeValue,
  min,
  max,
  fallbackValue,
  onBlur,
  onFocus,
  onKeyDown,
  ...rest
}) => {
  const [draftText, setDraftText] = useState<string>(() => String(value));
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (!isFocusedRef.current) {
      setDraftText(String(value));
    }
  }, [value]);

  const commitDraft = () => {
    const trimmed = draftText.trim();
    const parsed = trimmed === '' ? Number.NaN : Number(trimmed);
    const base = Number.isFinite(parsed) ? parsed : (fallbackValue ?? value);
    const clamped = Math.max(min, Math.min(max, Math.round(base)));
    setDraftText(String(clamped));
    if (clamped !== value) {
      onChangeValue(clamped);
    }
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      value={draftText}
      onFocus={(e) => {
        isFocusedRef.current = true;
        onFocus?.(e);
      }}
      onChange={(e) => {
        const digitsOnly = e.target.value.replace(/[^\d]/g, '');
        setDraftText(digitsOnly);
      }}
      onBlur={(e) => {
        isFocusedRef.current = false;
        commitDraft();
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitDraft();
          e.currentTarget.blur();
        }
        onKeyDown?.(e);
      }}
    />
  );
};
