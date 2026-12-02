import { useEffect, useRef, useState } from 'react';
import { appScreen, EMBEDDED_APP, LAYOUT_MESSAGE, webPage } from '../../../shared/browser-layout';
import App from '../App';
import { setBrowserTheme } from '../hooks/useTheme';

const portraitQuery = '(orientation: portrait) and (max-width: 1024px), (orientation: portrait) and (pointer: coarse)';

export default function BrowserLayout() {
  const [portrait, setPortrait] = useState(() => matchMedia(portraitQuery).matches);
  const [hasDesktop, setHasDesktop] = useState(!portrait);
  const [hasMobile, setHasMobile] = useState(portrait);
  const [mobileAvailable, setMobileAvailable] = useState(true);
  const frame = useRef<HTMLIFrameElement>(null);
  const showMobile = portrait && mobileAvailable;

  useEffect(() => {
    const media = matchMedia(portraitQuery);
    let current = media.matches;
    let width = document.documentElement.clientWidth;
    const send = () => frame.current?.contentWindow?.postMessage({
      type: LAYOUT_MESSAGE, active: current, route: current ? appScreen(location.hash) : undefined,
    }, location.origin);
    const onChange = () => {
      const field = frame.current?.contentDocument?.activeElement;
      const nextWidth = document.documentElement.clientWidth;
      // A mobile keyboard can make a portrait layout viewport look landscape.
      if (current && !media.matches && nextWidth === width && field?.matches('input, textarea, [contenteditable=true]')) return;
      width = nextWidth;
      if (current === media.matches) return;
      current = media.matches;
      if (current) setHasMobile(true);
      else {
        setHasDesktop(true);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }
      send();
      setPortrait(current);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow || event.data?.type !== LAYOUT_MESSAGE) return;
      if (event.data.ready) send();
      if (current && typeof event.data.dark === 'boolean') setBrowserTheme(event.data.dark);
      if (current && typeof event.data.route === 'string') {
        const page = webPage(event.data.route);
        if (page && location.hash !== `#${page}`) history.replaceState(history.state, '', `#${page}`);
      }
    };
    media.addEventListener('change', onChange);
    window.addEventListener('resize', onChange);
    window.addEventListener('hashchange', send);
    window.addEventListener('message', onMessage);
    return () => {
      media.removeEventListener('change', onChange);
      window.removeEventListener('resize', onChange);
      window.removeEventListener('hashchange', send);
      window.removeEventListener('message', onMessage);
    };
  }, []);

  useEffect(() => {
    if (!showMobile) return;
    const viewport = window.visualViewport;
    const fit = () => {
      if (!frame.current) return;
      const zoomed = viewport && viewport.scale !== 1;
      frame.current.style.height = `${zoomed ? window.innerHeight : viewport?.height ?? window.innerHeight}px`;
      frame.current.style.top = `${zoomed ? 0 : viewport?.offsetTop ?? 0}px`;
    };
    fit();
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    window.addEventListener('resize', fit);
    return () => {
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      window.removeEventListener('resize', fit);
    };
  }, [showMobile]);

  return <>
    {(hasDesktop || !mobileAvailable) && <div hidden={showMobile}><App visible={!showMobile} /></div>}
    {hasMobile && mobileAvailable && <iframe
      ref={frame}
      className="portrait-app"
      title="TTS Studio"
      src={EMBEDDED_APP}
      allow="autoplay; camera; microphone; clipboard-write"
      hidden={!portrait}
      onLoad={event => {
        if (!event.currentTarget.contentDocument?.documentElement.hasAttribute('data-tts-mobile')) setMobileAvailable(false);
      }}
    />}
  </>;
}
