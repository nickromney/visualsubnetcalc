// Small typed helpers over the DOM, so that page code states which element it expects.

/** The element with this id. Throws when the page does not have it, or has another kind of element there. */
export function byId(id: string): HTMLElement;
export function byId<T extends HTMLElement>(id: string, kind: abstract new () => T): T;
export function byId(id: string, kind: abstract new () => HTMLElement = HTMLElement): HTMLElement {
    const element = document.getElementById(id);
    if (!(element instanceof kind)) throw new Error(`#${id} is missing or is not a ${kind.name}`);
    return element;
}

export const inputById = (id: string): HTMLInputElement => byId(id, HTMLInputElement);

/** The nearest element matching `selector`, starting from where an event happened. */
export function closestTo<T extends Element = HTMLElement>(event: Event, selector: string): T | null {
    return event.target instanceof Element ? event.target.closest<T>(selector) : null;
}

/** Runs `handler` with the matching element, for events on elements inside `root`. */
export function onMatching<K extends keyof HTMLElementEventMap, T extends HTMLElement = HTMLElement>(
    root: HTMLElement | Document,
    type: K,
    selector: string,
    handler: (element: T, event: HTMLElementEventMap[K]) => void,
): void {
    root.addEventListener(type, event => {
        const element = closestTo<T>(event, selector);
        if (element && root.contains(element)) handler(element, event as HTMLElementEventMap[K]);
    });
}

const HTML_ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };

/** Notes and networks can come from an import, so they are escaped before they reach the HTML. */
export function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, char => HTML_ENTITIES[char] ?? char);
}
