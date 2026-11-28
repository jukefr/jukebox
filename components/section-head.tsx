import type { ReactNode } from 'react';

type SectionHeadProps = {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
};

export function SectionHead({ title, description, action }: SectionHeadProps) {
  return (
    <div className="section-head">
      <h2>{title}</h2>
      {description ? <p>{description}</p> : null}
      {action}
    </div>
  );
}
