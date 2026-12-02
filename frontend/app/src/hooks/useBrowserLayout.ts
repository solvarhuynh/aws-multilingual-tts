import { useGlobalSearchParams, useNavigationContainerRef, usePathname, router, type Href } from 'expo-router';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { LAYOUT_MESSAGE, appScreens, webPage } from '../../../shared/browser-layout';

export function useBrowserLayout() {
  const embedded = Platform.OS === 'web' && typeof window !== 'undefined' && window.parent !== window;
  const pathname = usePathname();
  const { mode } = useGlobalSearchParams<{ mode?: string }>();
  const navigation = useNavigationContainerRef();
  const [active, setActive] = useState(!embedded);
  const [linked, setLinked] = useState(false);
  const route = pathname === '/compose' ? mode === 'translation' ? appScreens.translation : appScreens.studio : pathname;
  const currentRoute = useRef(route);
  const pending = useRef<string | undefined>(undefined);
  useLayoutEffect(() => { currentRoute.current = route; }, [route]);

  useEffect(() => {
    if (!embedded) return;
    let announced = false;
    const announce = () => {
      if (announced || !navigation.getRootState()) return;
      announced = true;
      window.parent.postMessage({ type: LAYOUT_MESSAGE, ready: true }, location.origin);
    };
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== window.parent || event.data?.type !== LAYOUT_MESSAGE) return;
      setActive(event.data.active === true);
      const destination = event.data.route;
      if (typeof destination === 'string' && webPage(destination) && webPage(destination) !== webPage(currentRoute.current)) {
        pending.current = destination;
        router.navigate(destination as Href);
      }
      setLinked(true);
    };
    window.addEventListener('message', receive);
    const unsubscribe = navigation.addListener('state', announce);
    announce();
    return () => { unsubscribe(); window.removeEventListener('message', receive); };
  }, [embedded, navigation]);

  useEffect(() => {
    if (!embedded || !linked || !active || (pending.current && pending.current !== route)) return;
    pending.current = undefined;
    window.parent.postMessage({ type: LAYOUT_MESSAGE, route }, location.origin);
  }, [embedded, linked, active, route]);
  return active;
}
