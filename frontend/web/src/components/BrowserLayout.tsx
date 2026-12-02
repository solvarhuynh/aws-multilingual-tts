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
    const send = () => frame.current?.contentWindow?.postMessage({
      type: LAYOUT_MESSAGE, active: current, route: current ? appScreen(location.hash) : undefined,
    }, location.origin);
    const onChange = () => {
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
    window.addEventListener('message', onMessage);
    return () => {
      media.removeEventListener('change', onChange);
      window.removeEventListener('message', onMessage);
    };
  }, []);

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
