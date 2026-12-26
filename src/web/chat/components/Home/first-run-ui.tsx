import type { JSX } from 'react';

const BUTTON = 'flex h-[52px] w-full cursor-pointer items-center justify-center gap-3 rounded-[12px] text-[16px] font-medium !no-underline shadow-[0_12px_40px_rgba(0,0,0,0.45)] disabled:cursor-default disabled:opacity-60';
export const BIG = `${BUTTON} bg-[var(--color-solid)] !text-[var(--color-on-solid)] enabled:hover:bg-white`;
export const BIG_QUIET = `${BUTTON} border border-line-2 bg-surface !text-fg hover:bg-surface-2`;
export const ASIDE = 'cursor-pointer rounded-md px-2 py-1 text-[14px] !text-[#fff4dc] underline decoration-[#fff4dc66] underline-offset-4 [text-shadow:0_1px_8px_#060811,0_0_3px_#060811] hover:!text-white';
export const PANEL = 'w-full rounded-[14px] border border-line-2 bg-surface shadow-[0_24px_80px_rgba(0,0,0,0.55)]';

export function Heading({ title, about }: { title: string; about?: string }): JSX.Element {
  return (
    <div className="mb-7 text-center">
      <h1 className="text-balance text-[28px] font-medium leading-[1.15] tracking-[-0.02em] text-white [text-shadow:0_2px_18px_#060811] md:text-[34px]">{title}</h1>
      {about && <p className="mt-2 text-balance text-[15px] leading-[22px] text-[#fff4dc] [text-shadow:0_1px_10px_#060811,0_0_3px_#060811]">{about}</p>}
    </div>
  );
}
