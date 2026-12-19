import Link from 'next/link';
import type { ReactNode } from 'react';
import { Navigation, MobileNavigation } from './nav.tsx';
import { RoutePresentation } from './route-presentation.tsx';
import { MobileToolsPanel } from './mobile-tools-panel.tsx';
export function Shell({ children, reviewCount }: { children: ReactNode; reviewCount: number }) {
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Đến nội dung chính
      </a>
      <aside className="sidebar">
        <Link className="brand" href="/" prefetch={false} aria-label="Nihon Nihon — Hôm nay">
          <span className="brand-mark" lang="ja">
            日
          </span>
          <span>
            Nihon Nihon<small>Mỗi ngày một bước</small>
          </span>
        </Link>
        <p className="nav-caption">GÓC HỌC CỦA BẠN</p>
        <Navigation />
        <div className="sidebar-note">
          <span className="status-dot" />
          Không gian học riêng tư<small>Đi chậm, nhưng đều đặn.</small>
        </div>
        <div className="sidebar-footer">
          <Link href="/settings" prefetch={false}>Cài đặt</Link><Link href="/sources" prefetch={false}>Nguồn dữ liệu ↗</Link>
          <form action="/api/logout" method="post">
            <button className="quiet-button">Đăng xuất</button>
          </form>
        </div>
      </aside>
      <div className="main-sheet">
        <header className="topbar">
          <span className="topbar-label">Nihon Nihon<small>Tiếng Nhật · N5 → N2</small></span>
          <div className="topbar-links"><Link href="/settings" prefetch={false}>Cài đặt</Link>
            <Link href="/sources" prefetch={false} className="mobile-source">
              Nguồn dữ liệu
            </Link>
            <Link href="/srs" prefetch={false} className="review-pill">
              <span className="status-dot" />
              {reviewCount} thẻ trong hàng ôn
            </Link>
            <form action="/api/logout" method="post" className="mobile-logout">
              <button className="quiet-button">Đăng xuất</button>
            </form>
          </div>
        </header>
        <MobileToolsPanel>
          <form action="/common-tools/search" method="get" role="search" aria-label="Tìm trong thư viện">
            <label className="shared-search-label" htmlFor="global-search">Tìm từ, kanji, ngữ pháp hoặc Hán Việt</label>
            <div className="shared-search-controls">
              <input id="global-search" name="q" type="search" maxLength={160} placeholder="Tiếng Nhật, romaji, tiếng Việt…" />
              <button className="button" type="submit">Tìm</button>
            </div>
          </form>
          <nav className="shared-tool-links" aria-label="Công cụ học tập">
            <Link href="/shadowing" prefetch={false}>Shadowing</Link>
            <Link href="/common-tools/reports" prefetch={false}>Báo sai</Link>
            <Link href="/common-tools/progress" prefetch={false}>Tiến độ</Link>
          </nav>
        </MobileToolsPanel>
        <main id="main" tabIndex={-1}>
          <RoutePresentation>{children}</RoutePresentation>
        </main>
        <footer className="page-footer">
          Học để hiểu, ôn để nhớ.<span>Nihon Nihon</span>
        </footer>
      </div>
      <MobileNavigation />
    </div>
  );
}
