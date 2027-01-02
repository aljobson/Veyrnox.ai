import { useEffect, useState } from 'react';

/**
 * True from the moment the element comes within `margin` of the screen, and for good after that.
 * `scrollMargin` does the same for an element waiting inside a part that scrolls by itself; an older browser ignores it.
 */
export function useNearViewport(ref, { initial = false, margin = '300px 0px', scrollMargin = '0px' } = {}) {
  const [near, setNear] = useState(initial);
  useEffect(() => {
    const node = ref.current;
    if (!node || near) return undefined;
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return undefined; }
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setNear(true); }, { rootMargin: margin, scrollMargin });
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, near, margin, scrollMargin]);
  return near;
}
