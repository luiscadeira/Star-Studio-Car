import { useEffect, useState } from 'react';

interface BrandMarkProps {
  className?: string;
  src?: string;
  alt?: string;
}

export function BrandMark({
  className = 'w-6 h-6',
  src,
  alt = 'Logotipo',
}: BrandMarkProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${className} rounded-md object-contain`}
      />
    );
  }

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="2" y="2" width="28" height="28" rx="6" fill="#111418" />
      <path
        d="M16 6.5L18.4 13.6L25.5 16L18.4 18.4L16 25.5L13.6 18.4L6.5 16L13.6 13.6L16 6.5Z"
        fill="#D99B4E"
      />
      <circle cx="16" cy="16" r="2.1" fill="#111418" />
    </svg>
  );
}
