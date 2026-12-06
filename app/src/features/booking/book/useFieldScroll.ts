import { useRef, type ComponentRef } from 'react';
import { AccessibilityInfo, findNodeHandle, Platform, type LayoutChangeEvent, type ScrollView, type View } from 'react-native';

type FocusTarget = { focus?: () => void; setAttribute?: (name: string, value: string) => void };
type ViewNode = ComponentRef<typeof View>;

/**
 * `oorva_cx_booking`: lets a checklist item scroll the booking form to a section and move focus there.
 * Pass `scrollRef` to `Screen`, wrap each section in a View with `layoutFor(key)` / `nodeFor(key)`.
 */
export function useFieldScroll() {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const positions = useRef<Record<string, number>>({});
  const nodes = useRef<Record<string, ViewNode | null>>({});
  const focusers = useRef<Record<string, () => void>>({});

  const layoutFor = (key: string) => (event: LayoutChangeEvent) => {
    positions.current[key] = event.nativeEvent.layout.y;
  };
  const nodeFor = (key: string) => (node: ViewNode | null) => {
    nodes.current[key] = node;
  };
  // A field with its own focus (a text input) registers it; other sections receive accessibility focus.
  const registerFocus = (key: string, focus: (() => void) | null) => {
    if (focus) focusers.current[key] = focus;
    else delete focusers.current[key];
  };

  const goTo = (key: string) => {
    const y = positions.current[key];
    if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
    const focus = focusers.current[key];
    if (focus) {
      focus();
      return;
    }
    const node = nodes.current[key];
    if (!node) return;
    if (Platform.OS === 'web') {
      const element = node as unknown as FocusTarget;
      element.setAttribute?.('tabindex', '-1');
      element.focus?.();
      return;
    }
    const handle = findNodeHandle(node as unknown as Parameters<typeof findNodeHandle>[0]);
    if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
  };

  return { scrollRef, layoutFor, nodeFor, registerFocus, goTo };
}

export type FieldScroll = ReturnType<typeof useFieldScroll>;
