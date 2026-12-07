import { useEffect, useState } from 'react';

// Same width as Tailwind's max-md: phones and small tablets. Wider screens keep the desktop layout.
const query = () => window.matchMedia('(max-width: 767.98px)');

export const isMobileNow = () => query().matches;

export function useIsMobile() {
  const [mobile, setMobile] = useState(isMobileNow);
  useEffect(() => {
    const m = query();
    const update = () => setMobile(m.matches);
    update();
    m.addEventListener('change', update);
    return () => m.removeEventListener('change', update);
  }, []);
  return mobile;
}
