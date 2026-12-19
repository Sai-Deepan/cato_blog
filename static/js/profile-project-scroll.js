(() => {
    const list = document.querySelector('.profile-project-list');
    const controls = document.querySelector('.profile-project-controls');
    if (!list || !controls) return;
    const previous = controls.querySelector('.profile-project-prev');
    const next = controls.querySelector('.profile-project-next');
    const cards = [...list.querySelectorAll('.profile-project')];
    const update = () => {
        const center = list.scrollTop + list.clientHeight / 2;
        const overflow = list.scrollHeight - list.clientHeight;
        const activeIndex = cards.reduce((best, card, index) => {
            const distance = Math.abs(card.offsetTop + card.offsetHeight / 2 - center);
            return distance < best.distance ? { index, distance } : best;
        }, { index: 0, distance: Infinity }).index;
        cards.forEach((card, index) => card.classList.toggle('is-centered', index === activeIndex));
        previous.disabled = activeIndex === 0;
        next.disabled = activeIndex === cards.length - 1;
        controls.hidden = overflow <= 1;
    };
    const move = direction => {
        const activeIndex = cards.findIndex(card => card.classList.contains('is-centered'));
        const target = cards[activeIndex + direction];
        if (target) list.scrollTo({ top: target.offsetTop - (list.clientHeight - target.offsetHeight) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };
    previous.addEventListener('click', () => move(-1));
    next.addEventListener('click', () => move(1));
    let pending;
    function schedule() {
        pending ??= requestAnimationFrame(() => {
            pending = null;
            update();
        });
    }
    list.addEventListener('scroll', schedule, { passive: true });
    if (window.ResizeObserver) {
        const observer = new ResizeObserver(schedule);
        [list, ...cards].forEach(item => observer.observe(item));
    } else {
        window.addEventListener('resize', schedule);
    }
    update();
})();
