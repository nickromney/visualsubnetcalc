// The page's interactive parts: dialogs, the Tools menu, collapsing panels and tooltips.
// The data-bs-* attribute names and the CSS class names come from Bootstrap.

const byId = id => document.getElementById(id);

function openDialog(id) {
    const dialog = byId(id);
    if (!dialog.open) { dialog.showModal(); }
    dialog.classList.add('show');
}

function closeDialog(id) {
    byId(id).close();
}

for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('close', () => dialog.classList.remove('show'));
    // The dialog element fills the window, so a click on the element itself is outside the box
    dialog.addEventListener('mousedown', event => {
        if (event.target !== dialog) { return; }
        event.preventDefault(); // keeps focus on the button that opened the dialog
        dialog.close();
    });
}

function setMenuOpen(toggle, open) {
    toggle.nextElementSibling.classList.toggle('show', open);
    toggle.setAttribute('aria-expanded', open);
}

function setPanelOpen(panel, open) {
    panel.classList.toggle('show', open);
    const toggle = document.querySelector(`[data-bs-toggle="collapse"][data-bs-target="#${panel.id}"]`);
    toggle.classList.toggle('collapsed', !open);
    toggle.setAttribute('aria-expanded', open);
    const chevron = toggle.querySelector('i');
    if (chevron) {
        chevron.classList.toggle('bi-chevron-right', !open);
        chevron.classList.toggle('bi-chevron-down', open);
    }
}

document.addEventListener('click', event => {
    const menuToggle = event.target.closest('[data-bs-toggle="dropdown"]');
    for (const toggle of document.querySelectorAll('[data-bs-toggle="dropdown"]')) {
        setMenuOpen(toggle, toggle === menuToggle && toggle.getAttribute('aria-expanded') !== 'true');
    }

    if (event.target.closest('a[href="#"]')) { event.preventDefault(); }

    const dialogToggle = event.target.closest('[data-bs-toggle="modal"]');
    if (dialogToggle) { openDialog(dialogToggle.dataset.bsTarget.slice(1)); }

    const panelToggle = event.target.closest('[data-bs-toggle="collapse"]');
    if (panelToggle) {
        const panel = document.querySelector(panelToggle.dataset.bsTarget);
        const open = !panel.classList.contains('show');
        if (open && panel.dataset.bsParent) {
            document.querySelectorAll(`${panel.dataset.bsParent} .collapse.show`).forEach(other => setPanelOpen(other, false));
        }
        setPanelOpen(panel, open);
    }

    const dismiss = event.target.closest('[data-bs-dismiss]');
    if (dismiss?.dataset.bsDismiss === 'modal') { dismiss.closest('dialog').close(); }
    if (dismiss?.dataset.bsDismiss === 'alert') { dismiss.closest('.alert').remove(); }
});

document.addEventListener('keydown', event => {
    const menu = event.target.closest('.dropdown');
    if (!menu) { return; }
    const toggle = menu.querySelector('[data-bs-toggle="dropdown"]');
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
        setMenuOpen(toggle, false);
        toggle.focus();
        event.stopImmediatePropagation();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setMenuOpen(toggle, true);
        const items = [...menu.querySelectorAll('.dropdown-item')];
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const next = items.indexOf(document.activeElement) + step;
        items[Math.min(Math.max(next, 0), items.length - 1)].focus();
    }
});

const tooltips = new Map();
let tooltipCount = 0;

function showTooltip(target, text, className = '') {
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

function hideTooltip(target) {
    tooltips.get(target)?.remove();
    tooltips.delete(target);
    target.removeAttribute('aria-describedby');
}

// Elements with a data-tooltip attribute show it on hover and keyboard focus
let hintTarget = null;
function showHintFor(element) {
    const target = element?.closest?.('[data-tooltip]') ?? null;
    if (target === hintTarget) { return; }
    if (hintTarget) { hideTooltip(hintTarget); }
    hintTarget = target;
    if (target) { showTooltip(target, target.dataset.tooltip); }
}
document.addEventListener('mouseover', event => showHintFor(event.target));
document.addEventListener('focusin', event => showHintFor(event.target));
document.documentElement.addEventListener('mouseleave', () => showHintFor(null));
