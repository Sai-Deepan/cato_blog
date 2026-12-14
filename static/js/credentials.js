(() => {
    const section = document.querySelector('[data-credentials]');
    if (!section) return;
    const cards = [...section.querySelectorAll('.credential-card')];
    if (!cards.length) return;

    const kinds = [...section.querySelectorAll('.credentials-kinds button')];
    const issuer = section.querySelector('[data-issuer]');
    const previous = section.querySelector('[data-previous]');
    const next = section.querySelector('[data-next]');
    const gallery = section.querySelector('.credentials-gallery');
    const empty = section.querySelector('[data-filter-empty]');
    const count = section.querySelector('.credentials-count');
    const more = section.querySelector('[data-all-credentials]');
    const dialog = section.querySelector('.credential-dialog');
    const dialogImage = dialog.querySelector('img');
    const dialogTitle = dialog.querySelector('[data-dialog-title]');
    const dialogError = dialog.querySelector('[data-dialog-error]');
    const dialogPrevious = dialog.querySelector('[data-dialog-previous]');
    const dialogNext = dialog.querySelector('[data-dialog-next]');
    const dialogClose = dialog.querySelector('[data-dialog-close]');
    let kind = 'all';
    let index = 0;
    let visible = [];

    function render() {
        const active = visible[index];
        cards.forEach(card => { card.hidden = card !== active; });
        empty.hidden = Boolean(active);
        count.textContent = active
            ? `${String(index + 1).padStart(2, '0')} / ${String(visible.length).padStart(2, '0')} \u2014 ${active.querySelector('h3').textContent}`
            : '0 credentials';
        previous.disabled = next.disabled = dialogPrevious.disabled = dialogNext.disabled = visible.length < 2;
        if (dialog.open && active) {
            const image = active.querySelector('img');
            dialogTitle.textContent = active.querySelector('h3').textContent;
            dialogImage.alt = image.alt;
            dialogImage.hidden = false;
            dialogError.hidden = true;
            dialogImage.src = image.src;
        }
    }

    function filter() {
        visible = cards.filter(card => (kind === 'collection'
            || (kind === 'all' ? card.dataset.featured === 'true' : card.dataset.kind === kind))
            && (!issuer.value || card.dataset.issuer === issuer.value));
        index = 0;
        render();
    }

    function selectKind(value) {
        kind = value;
        kinds.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.kind === kind)));
        more.setAttribute('aria-pressed', String(kind === 'collection'));
        filter();
    }

    function move(step) {
        if (visible.length < 2) return;
        index = (index + step + visible.length) % visible.length;
        render();
    }

    function arrowKey(event) {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        move(event.key === 'ArrowRight' ? 1 : -1);
    }

    cards.forEach(card => {
        const link = card.querySelector('.credential-image-link');
        const image = link.querySelector('img');
        const showFallback = () => {
            link.hidden = true;
            card.querySelector('.credential-monogram').hidden = false;
        };
        image.addEventListener('error', showFallback);
        if (image.complete && !image.naturalWidth) showFallback();
        link.addEventListener('click', event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || typeof dialog.showModal !== 'function') return;
            event.preventDefault();
            dialog.showModal();
            render();
        });
    });
    dialogImage.addEventListener('error', () => {
        dialogImage.hidden = true;
        dialogError.hidden = false;
    });
    dialogClose.addEventListener('click', () => dialog.close());
    dialog.addEventListener('keydown', arrowKey);
    dialog.addEventListener('close', () => {
        const link = visible[index]?.querySelector('.credential-image-link');
        (link && !link.hidden ? link : gallery).focus();
    });

    kinds.forEach(button => button.addEventListener('click', () => selectKind(button.dataset.kind)));
    more.addEventListener('click', () => selectKind(kind === 'collection' ? 'all' : 'collection'));
    issuer.addEventListener('change', filter);
    previous.addEventListener('click', () => move(-1));
    next.addEventListener('click', () => move(1));
    dialogPrevious.addEventListener('click', () => move(-1));
    dialogNext.addEventListener('click', () => move(1));
    gallery.tabIndex = 0;
    gallery.addEventListener('keydown', event => {
        if (event.target === gallery || event.target.closest('.credential-image-link')) {
            if (event.target !== gallery && visible.length > 1 && ['ArrowLeft', 'ArrowRight'].includes(event.key)) gallery.focus();
            arrowKey(event);
        }
    });

    let touchStart;
    gallery.addEventListener('touchstart', event => {
        touchStart = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
    }, { passive: true });
    gallery.addEventListener('touchend', event => {
        if (!touchStart) return;
        const dx = event.changedTouches[0].clientX - touchStart.x;
        const dy = event.changedTouches[0].clientY - touchStart.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
        touchStart = null;
    }, { passive: true });
    gallery.addEventListener('touchcancel', () => { touchStart = null; }, { passive: true });
    section.classList.add('credentials-enhanced');
    section.querySelector('.credentials-tools').hidden = false;
    section.querySelector('.credentials-navigation').hidden = false;
    section.querySelector('.credentials-footer').hidden = false;
    filter();
})();
