(() => {
    const nav = document.querySelector('.navbar');
    const links = nav?.querySelector('ul');
    if (!links || !window.HTMLDialogElement?.prototype.showModal) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'site-menu';
    dialog.id = 'site-menu';
    dialog.setAttribute('aria-label', 'Navigation');
    function toggle(label) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'menu-toggle';
        button.setAttribute('aria-label', label);
        return button;
    }
    const open = toggle('Open navigation');
    const close = toggle('Close navigation');
    open.setAttribute('aria-controls', dialog.id);
    open.setAttribute('aria-expanded', 'false');
    nav.append(open, dialog);
    nav.classList.add('has-menu');
    Array.from(links.children).forEach((li, i) => {
        li.style.setProperty('--i', i);
        const link = li.firstElementChild;
        if (link.pathname === location.pathname) link.setAttribute('aria-current', 'page');
        else if (link.pathname !== '/' && location.pathname.startsWith(link.pathname)) {
            link.setAttribute('aria-current', 'location');
        }
    });
    dialog.append(close, links.cloneNode(true));
    open.addEventListener('click', () => {
        dialog.showModal();
        open.setAttribute('aria-expanded', 'true');
        close.focus({ preventScroll: true });
    });
    let closing;
    function finish() {
        closing?.cancel();
        closing = null;
        dialog.close();
        open.setAttribute('aria-expanded', 'false');
    }
    function dismiss() {
        if (closing) return;
        closing = window.portfolioMotion?.play(dialog, [
            { clipPath: 'inset(0)' }, { clipPath: 'inset(0 0 100%)' }
        ], { duration: parseFloat(getComputedStyle(nav).getPropertyValue('--menu-time')) || 200 });
        if (closing) closing.finished.then(finish, finish);
        else finish();
    }
    close.addEventListener('click', dismiss);
    dialog.addEventListener('cancel', e => { e.preventDefault(); dismiss(); });
    dialog.addEventListener('click', e => {
        if (e.target === dialog) dismiss();
        if (e.target.closest('a') && !e.metaKey && !e.ctrlKey) finish();
    });
    dialog.addEventListener('keydown', e => {
        if (e.key === '\\') e.stopPropagation();
    });
    window.addEventListener('pagehide', () => { if (dialog.open) finish(); });
})();
