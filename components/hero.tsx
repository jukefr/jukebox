import type { ReactNode } from 'react';

type HeroProps = {
  eyebrow?: ReactNode;
  title: ReactNode;
  lede?: ReactNode;
  actions?: ReactNode;
  aside?: ReactNode;
};

export function Hero({ eyebrow, title, lede, actions, aside }: HeroProps) {
  return (
    <section className="hero">
      <div className="wrap hero__inner">
        <div>
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <h1>{title}</h1>
          {lede ? <p className="lede">{lede}</p> : null}
          {actions ? <div className="actions">{actions}</div> : null}
        </div>
        {aside ? <div className="hero__aside">{aside}</div> : null}
      </div>
    </section>
  );
}
