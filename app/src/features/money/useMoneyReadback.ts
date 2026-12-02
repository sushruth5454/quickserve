import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';
import { MoneyReadbackController } from './moneyReadback';

export function useMoneyReadback<T>({
  key,
  enabled,
  read,
}: {
  key: string;
  enabled: boolean;
  read: () => Promise<T>;
}) {
  const controllerRef = useRef<MoneyReadbackController<T> | null>(null);
  if (!controllerRef.current) controllerRef.current = new MoneyReadbackController<T>(key, enabled);
  const controller = controllerRef.current;
  const readRef = useRef(read);
  readRef.current = read;
  const focusedRef = useRef(false);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useLayoutEffect(() => {
    controller.configure(key, enabled);
  }, [controller, enabled, key]);

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    () => controller.getSnapshot(key, enabled),
    () => controller.getSnapshot(key, enabled),
  );

  useFocusEffect(useCallback(() => {
    focusedRef.current = true;
    if (AppState.currentState === 'active' && enabled) void controller.reload(() => readRef.current());
    return () => {
      focusedRef.current = false;
      controller.invalidate();
    };
  }, [controller, enabled, key]));

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        controller.invalidate();
      } else if (focusedRef.current && enabledRef.current) {
        void controller.reload(() => readRef.current());
      }
    });
    return () => subscription.remove();
  }, [controller]);

  const reload = useCallback(
    () => {
      if (!enabledRef.current || !focusedRef.current || AppState.currentState !== 'active') return Promise.resolve();
      return controller.reload(() => readRef.current());
    },
    [controller],
  );

  return { ...snapshot, reload };
}
