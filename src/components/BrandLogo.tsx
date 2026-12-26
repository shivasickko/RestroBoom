export function BrandLogo({ dark = false, size = 'md' }: { dark?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  const iconClass = size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-11 h-11' : 'w-9 h-9';
  const textClass = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <span className={`${iconClass} rounded-xl bg-gradient-to-br from-orange-600 to-amber-700 flex items-center justify-center shadow-sm`}>
        <svg viewBox="0 0 64 64" className="w-[70%] h-[70%]" fill="none">
          <rect x="10" y="10" width="18" height="18" rx="3.5" stroke="#fff" strokeWidth="4.5" />
          <rect x="16" y="16" width="6" height="6" rx="1" fill="#fff" />
          <rect x="36" y="10" width="18" height="18" rx="3.5" stroke="#fff" strokeWidth="4.5" />
          <rect x="42" y="16" width="6" height="6" rx="1" fill="#fff" />
          <rect x="10" y="36" width="18" height="18" rx="3.5" stroke="#fff" strokeWidth="4.5" />
          <rect x="16" y="42" width="6" height="6" rx="1" fill="#fff" />
          <path d="M36 36h7v7h-7zM47 36h7v7h-7zM36 47h7v7h-7zM47 47h7v7h-7z" fill="#fed7aa" />
        </svg>
      </span>
      <span className={`font-extrabold tracking-tight ${textClass} ${dark ? 'text-white' : 'text-stone-900'}`}>
        Restro<span className="text-orange-600">Boom</span>
      </span>
    </span>
  );
}
