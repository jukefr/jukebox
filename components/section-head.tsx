import type { ReactNode } from 'react';

type SectionHeadProps = {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  layout?: 'stack' | 'split';
};

export function SectionHead({ title, description, action, layout = 'split' }: SectionHeadProps) {
  const cls = [
    'section-head',
    layout === 'split' ? 'section-head--split' : '',
    layout === 'split' && action ? 'section-head--has-action' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={cls}>
      <h2>{title}</h2>
      {description ? <p>{description}</p> : null}
      {action}
    </div>
  );
}
