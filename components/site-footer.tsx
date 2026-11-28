import Link from 'next/link';
import { site } from '@/site.config';

const year = new Date().getFullYear();

export function SiteFooter() {
  return (
    <footer className="site-foot">
      <div className="wrap">
        <div className="site-foot__grid">
          <div>
            <Link href="/" className="brand" style={{ marginBottom: '0.5rem' }}>
              <span className="brand__mark" aria-hidden="true">
                JB
              </span>
              {site.name}
            </Link>
            <p className="footer-note">{site.tagline}</p>
          </div>

          <div>
            <h2>Product</h2>
            <ul>
              {site.footer.product.map((item) => (
                <li key={item.href}>
                  <Link href={item.href}>{item.label}</Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h2>Site</h2>
            <ul>
              {site.footer.legal.map((item) => (
                <li key={item.href}>
                  <Link href={item.href}>{item.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="site-foot__bottom">
          <span>
            © {year} {site.author}
          </span>
          <span>Built with Bun, Next.js and Bulma</span>
        </div>
      </div>
    </footer>
  );
}
