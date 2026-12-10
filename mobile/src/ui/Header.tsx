import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

export function Header({ title, subtitle, onBack, right }: { title: string; subtitle?: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <header className="topbar">
      {onBack && <button className="icon-btn" onClick={onBack} aria-label="Volver"><ArrowLeft size={22} /></button>}
      <div className="topbar-title"><h1>{title}</h1>{subtitle && <span>{subtitle}</span>}</div>
      {right}
    </header>
  );
}
