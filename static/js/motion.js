(() => {
    const root = document.documentElement;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const desktop = matchMedia('(hover: hover) and (pointer: fine)');
    const light = navigator.connection?.saveData || navigator.hardwareConcurrency <= 4;
    const styles = getComputedStyle(root);
    const timing = {
        duration: parseFloat(styles.getPropertyValue('--glide')) || 420,
        easing: styles.getPropertyValue('--ease').trim() || 'ease-out'
    };
    const tuning = { spring: 180, damping: 27, maxShift: 7, tilt: 1.1, magnet: 4, threshold: .28 };
    const running = new Set();
    function play(node, frames, options = {}) {
        if (!node?.animate || reduced.matches || light) return;
        const effect = node.animate(frames, { ...timing, ...options });
        running.add(effect);
        effect.finished.then(() => running.delete(effect), () => running.delete(effect));
        return effect;
    }
    // Only animate the four headline figures. Keep the accessible value constant.
    function count(metrics) {
        if (!metrics.isConnected || reduced.matches || light || !window.IntersectionObserver) return;
        const format = new Intl.NumberFormat();
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            observer.disconnect();
            if (reduced.matches) return;
            const counters = Array.from(metrics.querySelectorAll('dd[data-total]'), amount => {
                const original = amount.firstChild;
                const label = document.createElement('span');
                label.className = 'activity-sr';
                const visual = document.createElement('bdi');
                visual.setAttribute('aria-hidden', 'true');
                original.replaceWith(label, visual);
                label.append(original);
                return (progress, done) => {
                    if (done) {
                        visual.remove();
                        label.replaceWith(original);
                    } else {
                        visual.textContent = format.format(Math.round(amount.dataset.total * progress)) + amount.dataset.unit;
                    }
                };
            });
            const startTime = performance.now();
            function tick(time) {
                const t = reduced.matches ? 1 : Math.min(1, Math.max(0, time - startTime) / timing.duration);
                counters.forEach(render => render(1 - (1 - t) ** 3, t === 1));
                if (t < 1) requestAnimationFrame(tick);
            }
            requestAnimationFrame(tick);
        });
        observer.observe(metrics);
    }
    window.portfolioMotion = { play, reduced, count };

    const sections = Array.from(document.querySelectorAll('.profile-index a'), link => ({
        link, target: document.getElementById(link.hash.slice(1))
    })).filter(item => item.target);
    const portrait = document.querySelector('.profile-portrait');
    const index = document.querySelector('.profile-index');
    let frame, previousY, previousTime, current, shift, speed;
    function schedule() {
        frame ??= requestAnimationFrame(update);
    }
    function update(now) {
        frame = null;
        const dt = Math.min(.04, Math.max(.001, (now - previousTime) / 1000));
        const y = scrollY;
        const line = Math.max(innerHeight * tuning.threshold, (index?.offsetHeight || 0) + 40);
        const next = sections.filter(item => item.target.getBoundingClientRect().top <= line).pop();
        const enabled = portrait && !light && !reduced.matches && desktop.matches && y < innerHeight * 1.5;
        const target = enabled ? Math.max(-1, Math.min(1, (y - previousY) / (dt * 1400))) * tuning.maxShift : 0;
        previousTime = now;
        previousY = y;
        if (current !== next) {
            current?.link.removeAttribute('aria-current');
            next?.link.setAttribute('aria-current', 'location');
            current = next;
        }
        if (!enabled || (!target && Math.abs(shift) < .04 && Math.abs(speed) < .4)) {
            if (shift) portrait.style.removeProperty('translate');
            shift = speed = 0;
            return;
        }
        speed += ((target - shift) * tuning.spring - speed * tuning.damping) * dt;
        shift += speed * dt;
        portrait.style.translate = '0 ' + shift.toFixed(2) + 'px';
        schedule();
    }

    function hover(element) {
        let box, pending, x, y;
        const card = element.matches('.profile-project');
        const clear = () => {
            cancelAnimationFrame(pending);
            pending = box = null;
            element.classList.remove('lit');
            element.style.removeProperty('translate');
        };
        function paint() {
            pending = null;
            if (!box) return;
            if (card) {
                element.style.setProperty('--pitch', -y * tuning.tilt + 'deg');
                element.style.setProperty('--yaw', x * tuning.tilt + 'deg');
                element.style.setProperty('--x', (x + 1) * 50 + '%');
                element.style.setProperty('--y', (y + 1) * 50 + '%');
                element.classList.add('lit');
            } else {
                element.style.translate = x * tuning.magnet + 'px ' + y * tuning.magnet + 'px';
            }
        }
        element.addEventListener('pointermove', event => {
            if (event.pointerType !== 'mouse' || !desktop.matches || reduced.matches || light) return;
            box ??= element.getBoundingClientRect();
            x = (event.clientX - box.left) * 2 / box.width - 1;
            y = (event.clientY - box.top) * 2 / box.height - 1;
            pending ??= requestAnimationFrame(paint);
        });
        element.addEventListener('pointerleave', clear);
        element.addEventListener('pointercancel', clear);
        return () => { if (box) clear(); };
    }
    const resets = Array.from(document.querySelectorAll('.profile-project,.home-button,.reading-button'), hover);
    document.querySelectorAll('.navbar a,.profile-index a').forEach(link => {
        link.addEventListener('pointerenter', event => {
            const rect = link.getBoundingClientRect();
            link.style.setProperty('--edge', event.clientX > rect.left + rect.width / 2 ? 'right' : 'left');
        });
    });
    const lens = document.querySelector('.research-lens');
    if (lens) new MutationObserver(() => play(lens, [
        { clipPath: 'inset(0 30% 0 0)', opacity: .65 }, { clipPath: 'inset(0)', opacity: 1 }
    ])).observe(lens, { childList: true, subtree: true });

    function stop() {
        cancelAnimationFrame(frame);
        frame = null;
        running.forEach(effect => effect.cancel());
        resets.forEach(reset => reset());
    }
    function start() {
        portrait?.style.removeProperty('translate');
        shift = speed = 0;
        previousY = scrollY;
        previousTime = performance.now();
        schedule();
    }
    if (index) {
        if (window.ResizeObserver) new ResizeObserver(schedule).observe(document.querySelector('.home-page'));
        window.addEventListener('resize', schedule);
        document.addEventListener('scroll', () => {
            resets.forEach(reset => reset());
            schedule();
        }, { passive: true, capture: true });
    }
    reduced.addEventListener('change', () => { stop(); schedule(); });
    window.addEventListener('pagehide', stop);
    window.addEventListener('pageshow', start);
    start();
})();
