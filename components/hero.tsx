import type { ReactNode } from 'react';

type HeroProps = {
  eyebrow?: ReactNode;
  title: ReactNode;
  lede?: ReactNode;
  actions?: ReactNode;
  aside?: ReactNode;
  posture?: 'counter' | 'banner';
};

export function Hero({ title, lede, actions, aside, posture = 'banner' }: HeroProps) {
  return (
    <section className={`hero hero--${posture}`}>
      {posture === 'counter' ? <canvas className="hero__horizon" aria-hidden="true" /> : null}
      <div className={`wrap hero__inner${aside ? '' : ' hero__inner--single'}`}>
        <div className="hero__copy">
          <h1>{title}</h1>
          {lede ? <p className="lede">{lede}</p> : null}
          {actions ? <div className="actions">{actions}</div> : null}
        </div>
        {aside ? <div className="hero__aside">{aside}</div> : null}
      </div>
    </section>
  );
}
