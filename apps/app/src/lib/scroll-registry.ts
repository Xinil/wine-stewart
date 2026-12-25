type Handler = () => void;

/**
 * Screens register a "scroll to top" handler keyed by their route, so tapping the tab you are
 * already on (Home on /home, Inventory on /inventory…) jumps back to the top instead of doing
 * nothing. A screen may have more than one scrollable (Screen + FlatList), hence the set.
 */
const handlers = new Map<string, Set<Handler>>();

export function registerScrollToTop(pathname: string, handler: Handler): () => void {
  const existing = handlers.get(pathname) ?? new Set<Handler>();
  existing.add(handler);
  handlers.set(pathname, existing);

  return () => {
    existing.delete(handler);
    if (existing.size === 0) handlers.delete(pathname);
  };
}

export function scrollActiveScreenToTop(pathname: string): boolean {
  const registered = handlers.get(pathname);
  if (!registered || registered.size === 0) return false;
  registered.forEach((handler) => handler());
  return true;
}
