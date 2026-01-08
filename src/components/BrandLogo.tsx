import Image from "next/image";
import Link from "next/link";

import { site } from "@/config/site";
import { cx } from "@/lib/cx";

type Props = {
  variant?: "full" | "mark";
  className?: string;
  href?: string;
};

export function BrandLogo({ variant = "full", className, href = "/" }: Props) {
  const src = variant === "mark" ? "/brand/logo-mark.svg" : "/brand/logo.svg";
  const alt = site.name;

  return (
    <Link
      href={href}
      className={cx("inline-flex items-center gap-2", className)}
      aria-label={alt}
    >
      <Image
        src={src}
        alt={alt}
        width={variant === "mark" ? 32 : 128}
        height={32}
        priority
      />
    </Link>
  );
}


