'use client';
import { useRef, useState, type ReactNode } from 'react';

export function MobileToolsPanel({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  function toggle() {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        requestAnimationFrame(() => {
          bodyRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
        });
      }
      return next;
    });
  }

  return (
    <div className="shared-tools" data-mobile-open={open ? 'true' : 'false'}>
      <button
        type="button"
        className="mobile-tools-toggle"
        aria-expanded={open}
        aria-controls="shared-tools-body"
        onClick={toggle}
      >
        <span className="mobile-tools-toggle-label">
          {open ? 'Thu gọn tìm kiếm & công cụ' : 'Tìm từ, kanji, ngữ pháp…'}
        </span>
        <span aria-hidden="true" className="mobile-tools-toggle-icon">
          {open ? '▲' : '⌕'}
        </span>
      </button>
      <div id="shared-tools-body" ref={bodyRef} className="shared-tools-body">
        {children}
      </div>
    </div>
  );
}
