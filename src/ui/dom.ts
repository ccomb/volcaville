type Kid = Node | string | null;
type Props = Record<string, string | number | boolean | ((e: never) => void) | undefined>;

/** An element: text children are always text, so names coming from a database can never become markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (typeof value === 'function') el.addEventListener(key.slice(2), value as unknown as EventListener);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  el.append(...kids.filter((k): k is Node | string => k !== null));
  return el;
}
export const key = (label: string): HTMLElement => h('kbd', {}, label);
