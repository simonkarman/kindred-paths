import { useEffect, useRef, useState } from 'react';

// Each picture is keyed by its card and face. Keep retries local to that
// picture, including when a public gallery's embedded thumbnail is corrupt.
export function useGalleryImage(src: string, inline?: string) {
  const ref = useRef<HTMLImageElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  useEffect(() => {
    const image = ref.current;
    if (!image || status !== 'loading') return;
    let timer: ReturnType<typeof setTimeout>;
    let observer: IntersectionObserver | undefined;
    const cleanup = () => {
      clearTimeout(timer);
      observer?.disconnect();
      observer = undefined;
      image.removeEventListener('load', ready);
      image.removeEventListener('error', retry);
    };
    function ready() {
      cleanup();
      setStatus('ready');
    }
    function retry() {
      cleanup();
      if (attempt === 2) setStatus('failed');
      else timer = setTimeout(() => setAttempt(attempt + 1), 600 * (attempt + 1));
    }
    // A cached image can finish before React hydrates the server markup.
    image.addEventListener('load', ready);
    image.addEventListener('error', retry);
    if (image.complete) {
      if (image.naturalWidth) ready();
      else retry();
    } else {
      // Lazy images may legitimately wait offscreen. Only time out a request
      // when the user has been waiting to see it.
      observer = new IntersectionObserver(([entry]) => {
        if (!observer) return;
        clearTimeout(timer);
        if (entry.isIntersecting) timer = setTimeout(() => {
          if (image.complete && image.naturalWidth) ready();
          else retry();
        }, 15_000);
      });
      observer.observe(image);
    }
    return cleanup;
  }, [attempt, status]);

  const url = attempt ? src + (src.includes('?') ? '&' : '?') + 'retry=' + attempt : inline || src;
  return { ref, status, attempt, url };
}
