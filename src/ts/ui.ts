// The page's interactive parts: dialogs, the Tools menu, collapsing panels and tooltips.
// The data-bs-* attribute names and the CSS class names come from Bootstrap.

import { byId, closestTo } from './dom.js';

export function openDialog(id: string): void {
    const dialog = byId(id, HTMLDialogElement);
    if (!dialog.open) dialog.showModal();
    dialog.classList.add('show');
}

export function closeDialog(id: string): void {
    byId(id, HTMLDialogElement).close();
}

for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('close', () => dialog.classList.remove('show'));
    // The dialog element fills the window, so a click on the element itself is outside the box
    dialog.addEventListener('mousedown', event => {
        if (event.target !== dialog) return;
        event.preventDefault(); // keeps focus on the button that opened the dialog
        dialog.close();
    });
}

function setMenuOpen(toggle: HTMLElement, open: boolean): void {
    toggle.nextElementSibling?.classList.toggle('show', open);
    toggle.setAttribute('aria-expanded', String(open));
}

function setPanelOpen(panel: HTMLElement, open: boolean): void {
    panel.classList.toggle('show', open);
    const toggle = document.querySelector(`[data-bs-toggle="collapse"][data-bs-target="#${panel.id}"]`);
    if (!toggle) return;
    toggle.classList.toggle('collapsed', !open);
    toggle.setAttribute('aria-expanded', String(open));
    const chevron = toggle.querySelector('i');
    if (chevron) {
        chevron.classList.toggle('bi-chevron-right', !open);
        chevron.classList.toggle('bi-chevron-down', open);
    }
}

document.addEventListener('click', event => {
    const menuToggle = closestTo(event, '[data-bs-toggle="dropdown"]');
    for (const toggle of document.querySelectorAll<HTMLElement>('[data-bs-toggle="dropdown"]')) {
        setMenuOpen(toggle, toggle === menuToggle && toggle.getAttribute('aria-expanded') !== 'true');
    }

    if (closestTo(event, 'a[href="#"]')) event.preventDefault();

    const dialogTarget = closestTo(event, '[data-bs-toggle="modal"]')?.dataset['bsTarget'];
    if (dialogTarget) openDialog(dialogTarget.slice(1));

    const panelTarget = closestTo(event, '[data-bs-toggle="collapse"]')?.dataset['bsTarget'];
    const panel = panelTarget ? document.querySelector<HTMLElement>(panelTarget) : null;
    if (panel) {
        const open = !panel.classList.contains('show');
        const group = panel.dataset['bsParent'];
        if (open && group) {
            document.querySelectorAll<HTMLElement>(`${group} .collapse.show`).forEach(other => {
                setPanelOpen(other, false);
            });
        }
        setPanelOpen(panel, open);
    }

    const dismiss = closestTo(event, '[data-bs-dismiss]');
    if (dismiss?.dataset['bsDismiss'] === 'modal') dismiss.closest('dialog')?.close();
    if (dismiss?.dataset['bsDismiss'] === 'alert') dismiss.closest('.alert')?.remove();
});

document.addEventListener('keydown', event => {
    const menu = closestTo(event, '.dropdown');
    const toggle = menu?.querySelector<HTMLElement>('[data-bs-toggle="dropdown"]');
    if (!menu || !toggle) return;
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
        setMenuOpen(toggle, false);
        toggle.focus();
        event.stopImmediatePropagation();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setMenuOpen(toggle, true);
        // Items the IPv6 page hides cannot take focus, so leave them out
        const items = [...menu.querySelectorAll<HTMLElement>('.dropdown-item')].filter(item => item.offsetParent !== null);
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const next = items.findIndex(item => item === document.activeElement) + step;
        items[Math.min(Math.max(next, 0), items.length - 1)]?.focus();
    }
});

const tooltips = new Map<HTMLElement, HTMLElement>();
let tooltipCount = 0;

export function showTooltip(target: HTMLElement, text: string, className = ''): void {
    hideTooltip(target);
    const tip = document.createElement('div');
    tip.className = `tooltip ${className}`;
    tip.id = `tooltip-${++tooltipCount}`;
    tip.setAttribute('role', 'tooltip');
    tip.textContent = text;
    document.body.append(tip);
    target.setAttribute('aria-describedby', tip.id);
    tooltips.set(target, tip);

    const box = target.getBoundingClientRect();
    const gap = 8;
    const fitsAbove = box.top >= tip.offsetHeight + gap;
    const left = box.left + (box.width - tip.offsetWidth) / 2;
    tip.classList.toggle('tooltip-below', !fitsAbove);
    tip.style.top = `${scrollY + (fitsAbove ? box.top - tip.offsetHeight - gap : box.bottom + gap)}px`;
    tip.style.left = `${scrollX + Math.max(4, Math.min(left, document.documentElement.clientWidth - tip.offsetWidth - 4))}px`;
}

export function hideTooltip(target: HTMLElement): void {
    tooltips.get(target)?.remove();
    tooltips.delete(target);
    target.removeAttribute('aria-describedby');
}

// Elements with a data-tooltip attribute show it on hover and keyboard focus
let hintTarget: HTMLElement | null = null;

/** A touch screen has no hover: a tap would leave the hint up, over the thing tapped. */
const noHover = window.matchMedia('(hover: none)');

function showHintFor(event: Event | null): void {
    const target = event && !noHover.matches ? closestTo(event, '[data-tooltip]') : null;
    if (target === hintTarget) return;
    if (hintTarget) hideTooltip(hintTarget);
    hintTarget = target;
    if (target) showTooltip(target, target.dataset['tooltip'] ?? '');
}
document.addEventListener('mouseover', showHintFor);
document.addEventListener('focusin', showHintFor);
document.documentElement.addEventListener('mouseleave', () => showHintFor(null));
