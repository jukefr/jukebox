import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { guideBySlug, formatDate } from '@/lib/guides';
import { Article } from '@/components/article';
import { JsonLd } from '@/components/json-ld';

const guide = guideBySlug('deploy-to-a-vps')!;

export const metadata = pageMetadata({
  title: `${guide.title} · ${guide.description}`,
  description: guide.description,
  path: `/guides/${guide.slug}`,
  type: 'article',
});

export default function DeployGuide() {
  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: guide.title,
          description: guide.description,
          datePublished: guide.date,
          dateModified: guide.date,
          author: { '@type': 'Person', name: 'Your Name' },
        }}
      />

      <Article
        title={guide.title}
        description={guide.description}
        meta={`${guide.minutes} min read · ${formatDate(guide.date)}`}
      >
        <p>
          The target is a single small VPS that already has Caddy. Releases go up as a new directory
          and a symlink switches over. If the new process fails its health check, the previous
          release stays live.
        </p>

        <h2>What you need</h2>
        <ul>
          <li>A VPS with a non-root user that has sudo.</li>
          <li>A domain pointing at the VPS. This guide uses <code>fieldnote.example</code>.</li>
          <li>Caddy installed and running on ports 80 and 443.</li>
          <li>Bun on the server, because the service runs <code>bun server.js</code>.</li>
        </ul>

        <pre>
          <code>{`# on the server
curl -fsSL https://bun.sh/install | bash
sudo apt install caddy`}</code>
        </pre>

        <h2>Server layout</h2>
        <p>
          Keep releases separate so a rollback is a symlink change, not a rebuild.
        </p>

        <pre>
          <code>{`/srv/fieldnote/
  releases/
    2026-11-28T10-00-00/
      .next/standalone/
      .next/static/
      public/
      node_modules/          # from the standalone build
  current -> releases/2026-11-28T10-00-00
  shared/.env`}</code>
        </pre>

        <p>
          Create it once and give the deploy user ownership:
        </p>

        <pre>
          <code>{`sudo mkdir -p /srv/fieldnote/releases /srv/fieldnote/shared
sudo chown -R deploy:deploy /srv/fieldnote`}</code>
        </pre>

        <h2>The systemd unit</h2>
        <p>
          The service reads <code>/srv/fieldnote/current</code>, so a symlink swap is enough to
          deploy a new release.
        </p>

        <pre>
          <code>{`# /etc/systemd/system/fieldnote.service
[Unit]
Description=fieldnote
After=network.target

[Service]
Type=simple
User=deploy
WorkingDirectory=/srv/fieldnote/current
EnvironmentFile=/srv/fieldnote/shared/.env
Environment=NODE_ENV=production
Environment=PORT=3000
ExecStart=/home/deploy/.bun/bin/bun run start
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target`}</code>
        </pre>

        <h2>Caddy</h2>
        <p>
          Caddy handles TLS and proxies to the Next process. Keep the WebSocket header set even if
          the site does not use sockets yet; it costs nothing and saves a debugging session later.
        </p>

        <pre>
          <code>{`fieldnote.example {
	encode zstd gzip

	header {
		X-Content-Type-Options nosniff
		Referrer-Policy strict-origin-when-cross-origin
		Permissions-Policy "camera=(), microphone=(), geolocation=()"
	}

	reverse_proxy 127.0.0.1:3000 {
		header_up X-Forwarded-Proto {scheme}
	}
}`}</code>
        </pre>

        <p>
          Reload with <code>sudo systemctl reload caddy</code>. The first request after DNS
          propagates triggers certificate issuance.
        </p>

        <h2>The deploy script</h2>
        <p>
          <code>scripts/deploy.sh</code> builds locally with the standalone output, copies the
          release, switches the symlink and restarts the service. It rolls back if the health check
          fails.
        </p>

        <pre>
          <code>{`export DEPLOY_HOST=deploy@203.0.113.10
export DEPLOY_PATH=/srv/fieldnote
export SERVICE_NAME=fieldnote
export HEALTH_URL=http://127.0.0.1:3000/

./scripts/deploy.sh`}</code>
        </pre>

        <p>
          The script expects an SSH key, not a password. Put the host in <code>~/.ssh/config</code>{' '}
          and use the alias, or keep the full <code>user@host</code> in the variable.
        </p>

        <h2>First deploy</h2>
        <ol>
          <li>Run the build locally: <code>bun run build</code>.</li>
          <li>Run <code>./scripts/deploy.sh</code> once with <code>DRY_RUN=1</code> to see the rsync paths.</li>
          <li>Deploy for real. The script creates the release directory and switches the symlink.</li>
          <li>
            Check <code>systemctl status fieldnote</code> and <code>journalctl -u fieldnote -n 80</code>.
          </li>
          <li>Request the domain and confirm the certificate.</li>
        </ol>

        <h2>Rolling back</h2>
        <p>
          Every release is kept for 30 days. To go back, point the symlink at the previous
          directory and restart:
        </p>

        <pre>
          <code>{`ssh deploy@host 'ln -sfn /srv/fieldnote/releases/<previous> /srv/fieldnote/current && sudo systemctl restart fieldnote'`}</code>
        </pre>

        <p>
          The deploy script does this automatically when <code>HEALTH_URL</code> does not return 200
          within ten seconds.
        </p>

        <h2>Environment variables</h2>
        <p>
          Put production values in <code>/srv/fieldnote/shared/.env</code> and restart the service
          after editing. Anything prefixed with <code>NEXT_PUBLIC_</code> is compiled into the
          client bundle at build time, so changing an AdSense id means a new deploy.
        </p>

        <div className="callout">
          <p>
            Keep the VPS firewall closed except for 22, 80 and 443. Caddy terminates TLS, so nothing
            else needs to listen publicly.
          </p>
        </div>

        <p>
          Next: <Link href="/guides/turn-on-adsense">turn on AdSense</Link> once the site has been
          live for a week and the pages are indexed.
        </p>
      </Article>
    </>
  );
}
