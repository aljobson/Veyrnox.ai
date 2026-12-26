"use client";
import dynamic from 'next/dynamic';
import { Logo } from '../app/veyrnox/_components/Logo';
import { useReducedMotion } from '../app/veyrnox/_lib/useReducedMotion';

// AuthGate is mounted on every page, so Vey is fetched when the box opens.
const VeyCharacter = dynamic(() => import('../app/veyrnox/_components/VeyCharacter'), { ssr: false });

// One shape for every way in.
export const WAY_IN = "vx-press flex min-h-11 w-full items-center justify-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold disabled:opacity-60";
export const WAY_IN_OUTLINE = `${WAY_IN} border-vx-border bg-vx-base text-vx-fg hover:border-vx-accent`;

/** The mark and Vey, as on the phone app's sign-in screen. Decoration: the title below says what the box is for. */
export default function AuthGateHeader() {
    const reduced = useReducedMotion();
    return (
        <div className="flex min-w-0 items-center gap-3">
            <Logo size={28} />
            <span aria-hidden="true" data-auth-vey className="block h-14 w-[52px] shrink-0 [&>svg]:drop-shadow-none">
                <VeyCharacter pose="wave" reducedMotion={reduced} />
            </span>
        </div>
    );
}
