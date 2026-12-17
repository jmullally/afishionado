/** Shared vi.mock factories for the offline component tests. */
import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from "react";

/** next/link as a plain anchor that doesn't navigate (jsdom can't). */
export function MockLink({
  href,
  onClick,
  children,
  ...rest
}: { href: string; children: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      href={href}
      {...rest}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        e.preventDefault();
        onClick?.(e);
      }}
    >
      {children}
    </a>
  );
}
