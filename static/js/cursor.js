(() => {
    const pointer = document.getElementById('pointerCursor');
    const follow = document.getElementById('followCursor');
    const root = document.documentElement;
    const enabled = matchMedia('(pointer: fine) and (hover: hover) and (prefers-reduced-motion: no-preference)');
    let x, y, frame;
    function hide() {
        cancelAnimationFrame(frame);
        frame = null;
        root.classList.remove('tracking');
    }
    function paint() {
        frame = null;
        root.classList.add('tracking');
        const transform = 'translate3d(' + x + 'px,' + y + 'px,0) translate(-50%,-50%)';
        pointer.style.transform = transform;
        if (follow.classList.contains('expanded')) follow.style.transform = transform;
    }
    window.addEventListener('pointermove', event => {
        if (!enabled.matches || event.pointerType !== 'mouse' || event.target.closest('dialog,input,textarea,select')) {
            hide();
            return;
        }
        x = event.clientX;
        y = event.clientY;
        frame ??= requestAnimationFrame(paint);
    }, { passive: true });
    root.addEventListener('pointerleave', hide);
    window.addEventListener('blur', hide);
    window.addEventListener('pagehide', hide);
    enabled.addEventListener('change', hide);
    document.querySelectorAll('[data-cursor-text]').forEach(item => {
        item.addEventListener('pointerenter', () => {
            follow.textContent = item.dataset.cursorText;
            follow.classList.add('expanded');
        });
        item.addEventListener('pointerleave', () => follow.classList.remove('expanded'));
    });
})();
