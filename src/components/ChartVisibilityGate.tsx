import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChartSkeleton } from './Skeletons';

/**
 * Defers mounting heavy chart subtrees until the container approaches the viewport.
 */
export function ChartVisibilityGate({
  children,
  heightClass = 'h-64',
  rootMargin = '120px',
}: {
  children: ReactNode;
  heightClass?: string;
  rootMargin?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible, rootMargin]);

  return (
    <div ref={ref} className={`${heightClass} w-full`}>
      {visible ? children : <ChartSkeleton heightClass={heightClass} />}
    </div>
  );
}
