const DEFAULT_EVENTS_API = 'https://music-map-events.billtribble.workers.dev';
const VISITOR_SEED_KEY = 'btmm.visitor_seed';
const IGNORE_ANALYTICS_KEY = 'bt_ignore_analytics';
const SKIPGC_KEY = 'skipgc';
const EMAIL_CHECK_RE = /^[^\s@<>,"';:\\]+@[^\s@<>,"';:\\]+\.[a-zA-Z]{2,}$/;

function getEventsApiBase() {
    if (typeof window !== 'undefined') {
        if (typeof window.BTMM_EVENTS_API_URL === 'string' && window.BTMM_EVENTS_API_URL.trim()) {
            return window.BTMM_EVENTS_API_URL.trim().replace(/\/+$/, '');
        }
        try {
            const u = new URL(window.location.href);
            const qp = u.searchParams.get('events_api');
            if (qp) {
                const parsed = new URL(qp.trim());
                const isLoopback =
                    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
                    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
                const isProdWorker = parsed.origin === DEFAULT_EVENTS_API;
                if (isLoopback || isProdWorker) return parsed.origin;
            }
        } catch (_) {}
    }
    return DEFAULT_EVENTS_API;
}

function getOrCreateVisitorSeed() {
    try {
        const existing = localStorage.getItem(VISITOR_SEED_KEY);
        if (existing && existing.length >= 16) return existing;
        const arr = new Uint8Array(16);
        if (window.crypto && window.crypto.getRandomValues) {
            window.crypto.getRandomValues(arr);
        } else {
            for (let i = 0; i < 16; i++) arr[i] = Math.floor(Math.random() * 256);
        }
        const seed = Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
        localStorage.setItem(VISITOR_SEED_KEY, seed);
        return seed;
    } catch (_) {
        return '';
    }
}

function isOwnerDevice() {
    try {
        if (localStorage.getItem(IGNORE_ANALYTICS_KEY) === '1' || localStorage.getItem(SKIPGC_KEY) === 't') {
            return true;
        }
    } catch (_) {}
    return Boolean(typeof window !== 'undefined' && window.__BT_SKIP_GC__ === true);
}

function isBotClient() {
    if (typeof window !== 'undefined' && window.__BT_ALLOW_TEST_CLICKS__ === true) return false;
    if (typeof navigator !== 'undefined' && navigator.webdriver) return true;
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
    return /HeadlessChrome|PhantomJS|Playwright|Puppeteer|Selenium|Googlebot|bingbot|Baiduspider|YandexBot|DuckDuckBot|Slurp|AhrefsBot|SemrushBot|MJ12bot|DotBot|PetalBot|Bytespider|facebookexternalhit|Facebot|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|TelegramBot|Applebot|ia_archiver/i.test(ua);
}

function trackWaitlistClick(buttonId) {
    try {
        if (isBotClient()) return;
        const payload = {
            product: 'sangha',
            button_id: buttonId || 'early-access-cta',
            session_id: getOrCreateVisitorSeed(),
            is_owner: isOwnerDevice()
        };
        if (typeof window !== 'undefined' && window.__BT_ALLOW_TEST_CLICKS__ === true) {
            payload.allow_test_bot = true;
        }
        const endpoint = `${getEventsApiBase()}/api/waitlist-click`;
        const bodyStr = JSON.stringify(payload);
        let sent = false;
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
            try {
                sent = navigator.sendBeacon(endpoint, bodyStr);
            } catch (_) {
                sent = false;
            }
        }
        if (!sent && typeof fetch === 'function') {
            fetch(endpoint, {
                method: 'POST',
                mode: 'cors',
                credentials: 'omit',
                keepalive: true,
                headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
                body: bodyStr
            }).catch(() => {});
        }
    } catch (_) {}
}

(function syncExplicitOwnerParamRemote() {
    try {
        const qp = new URLSearchParams(window.location.search).get('owner');
        if (qp !== '1' && qp !== '0') return;
        const seed = getOrCreateVisitorSeed();
        if (!seed || seed.length < 16) return;
        fetch(getEventsApiBase() + '/api/enroll-owner-session', {
            method: 'POST',
            mode: 'cors',
            credentials: 'omit',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ session_id: seed, is_owner: qp === '1' })
        }).catch(() => {});
    } catch (_) {}
})();

function resolveScrollTarget(href) {
    if (!href || !href.startsWith('#') || href === '#') return null;
    if (href === '#downloads' || href === '#download' || href === '#early-access') {
        return document.getElementById('early-access');
    }
    try {
        return document.querySelector(href);
    } catch (_) {
        return null;
    }
}

// Smooth scroll for nav & hero links (including #downloads / #download aliases)
document.querySelectorAll('a[href^="#"]').forEach(link => {
    link.addEventListener('click', e => {
        const href = link.getAttribute('href');
        const target = resolveScrollTarget(href);
        if (target) {
            e.preventDefault();
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            if (target.id === 'early-access') {
                trackWaitlistClick(
                    link.id || (link.classList.contains('nav-link--cta') ? 'nav-early-access-cta' : 'early-access-cta')
                );
                const emailInput = document.getElementById('waitlist-email');
                const stepEmail = document.getElementById('waitlist-step-email');
                if (emailInput && stepEmail && !stepEmail.hidden) {
                    setTimeout(() => {
                        emailInput.focus({ preventScroll: true });
                    }, 350);
                }
            }
        }
    });
});

if (window.location.hash === '#downloads' || window.location.hash === '#download') {
    const earlyEl = document.getElementById('early-access');
    if (earlyEl) {
        requestAnimationFrame(() => {
            earlyEl.scrollIntoView({ behavior: 'auto', block: 'start' });
        });
    }
}

// 2-Step Progressive Early Access Waitlist
(function initWaitlistForm() {
    const form = document.getElementById('waitlist-form');
    const emailInput = document.getElementById('waitlist-email');
    const hpInput = document.getElementById('waitlist-website');
    const submitBtn = document.getElementById('waitlist-submit');
    const submitLabel = document.getElementById('waitlist-submit-label');
    const feedbackEl = document.getElementById('waitlist-feedback');
    const stepEmail = document.getElementById('waitlist-step-email');
    const stepConfirm = document.getElementById('waitlist-step-confirm');
    const confirmDescEl = document.getElementById('waitlist-confirm-desc');
    const confirmedEmailEl = document.getElementById('waitlist-confirmed-email');
    const downloadLinkEl = document.getElementById('waitlist-download-link');
    const platformStatusEl = document.getElementById('waitlist-platform-status');
    const preSetupButtons = stepEmail ? stepEmail.querySelectorAll('.waitlist-setup-btn') : [];
    const confirmSetupBlock = document.getElementById('waitlist-confirm-setup');
    const confirmSetupButtons = stepConfirm ? stepConfirm.querySelectorAll('.waitlist-setup-btn') : [];

    if (!form || !emailInput || !submitBtn) return;

    let activeEmail = '';
    let activeSignupToken = '';
    let selectedPlatform = '';
    let submitting = false;

    preSetupButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            const platform = btn.getAttribute('data-platform') || '';
            if (!platform) return;
            selectedPlatform = selectedPlatform === platform ? '' : platform;
            preSetupButtons.forEach(other => {
                const match = other.getAttribute('data-platform') === selectedPlatform;
                other.classList.toggle('is-selected', match);
                other.setAttribute('aria-pressed', match ? 'true' : 'false');
            });
        });
    });

    function setError(msg) {
        emailInput.classList.add('is-invalid');
        if (feedbackEl) {
            feedbackEl.textContent = msg;
            feedbackEl.classList.add('is-error');
        }
    }

    function clearError() {
        emailInput.classList.remove('is-invalid');
        if (feedbackEl) {
            feedbackEl.textContent = 'Direct link to the latest build. Occasional updates only — unsubscribe anytime.';
            feedbackEl.classList.remove('is-error');
        }
    }

    emailInput.addEventListener('input', () => {
        if (emailInput.classList.contains('is-invalid')) {
            clearError();
        }
    });

    form.addEventListener('submit', async e => {
        e.preventDefault();
        if (submitting) return;

        const rawEmail = emailInput.value.trim();
        const domain = (rawEmail.split('@')[1] || '');
        if (
            !rawEmail ||
            rawEmail.length > 254 ||
            !EMAIL_CHECK_RE.test(rawEmail) ||
            domain.includes('..') ||
            domain.startsWith('.') ||
            domain.endsWith('.')
        ) {
            setError('Please enter a valid email address.');
            emailInput.focus();
            return;
        }

        clearError();
        submitting = true;
        submitBtn.disabled = true;
        if (submitLabel) submitLabel.textContent = 'Saving…';

        try {
            const payload = {
                email: rawEmail,
                website: hpInput ? hpInput.value : '',
                source: 'sangha-looper',
                session_id: getOrCreateVisitorSeed(),
                is_owner: isOwnerDevice()
            };
            if (selectedPlatform) {
                payload.platform = selectedPlatform;
            }
            const resp = await fetch(`${getEventsApiBase()}/api/sangha-interest`, {
                method: 'POST',
                mode: 'cors',
                credentials: 'omit',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            const data = await resp.json().catch(() => ({}));
            if (!resp.ok || !data.ok) {
                throw new Error(data.error || 'Could not save right now. Please try again in a moment.');
            }

            activeEmail = rawEmail;
            activeSignupToken = data.signup_token || '';
            if (downloadLinkEl && data.download_url) {
                downloadLinkEl.href = data.download_url;
            }
            if (confirmDescEl && data.welcome_email_sent) {
                confirmDescEl.innerHTML = `We've emailed the download link to <strong class="waitlist-email-echo"></strong> — or grab the latest macOS build right below:`;
                const strong = confirmDescEl.querySelector('strong');
                if (strong) strong.textContent = rawEmail;
            } else if (confirmedEmailEl) {
                confirmedEmailEl.textContent = rawEmail;
            }
            if (confirmSetupBlock) {
                confirmSetupBlock.hidden = Boolean(selectedPlatform);
            }
            if (stepEmail) stepEmail.hidden = true;
            if (stepConfirm) stepConfirm.hidden = false;
        } catch (err) {
            setError((err && err.message) || 'Could not save right now. Please try again in a moment.');
        } finally {
            submitting = false;
            submitBtn.disabled = false;
            if (submitLabel) submitLabel.textContent = 'Download';
        }
    });

    confirmSetupButtons.forEach(btn => {
        btn.addEventListener('click', async () => {
            const platform = btn.getAttribute('data-platform');
            if (!platform || !activeEmail || !activeSignupToken) return;

            confirmSetupButtons.forEach(other => {
                const match = other === btn;
                other.classList.toggle('is-selected', match);
                other.setAttribute('aria-pressed', match ? 'true' : 'false');
            });

            if (platformStatusEl) {
                platformStatusEl.hidden = false;
                platformStatusEl.textContent = 'Saving…';
            }

            try {
                const resp = await fetch(`${getEventsApiBase()}/api/sangha-interest`, {
                    method: 'POST',
                    mode: 'cors',
                    credentials: 'omit',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        email: activeEmail,
                        signup_token: activeSignupToken,
                        platform
                    })
                });
                const data = await resp.json().catch(() => ({}));
                if (resp.ok && data.ok && platformStatusEl) {
                    platformStatusEl.textContent = 'Saved ✓';
                } else if (platformStatusEl) {
                    platformStatusEl.hidden = true;
                }
            } catch (_) {
                if (platformStatusEl) platformStatusEl.hidden = true;
            }
        });
    });
})();

const THEMES = [
    {
        name: 'teal',
        color: '#008489',
        rgb: '0, 132, 137',
        darkColor: '#57DEE3',
        darkRgb: '87, 222, 227',
        btnText: '#ffffff',
        darkBtnText: '#0a0a0f'
    },
    {
        name: 'blue',
        color: '#0066cc',
        rgb: '0, 102, 204',
        darkColor: '#6ec1ff',
        darkRgb: '110, 193, 255',
        btnText: '#ffffff',
        darkBtnText: '#0a0a0f'
    }
];

let currentThemeIndex = 0;

function setTheme(theme) {
    const root = document.documentElement;
    // Force dark mode for now
    const isDark = true;
    
    const color = isDark ? theme.darkColor : theme.color;
    const rgb = isDark ? theme.darkRgb : theme.rgb;
    const btnText = isDark ? theme.darkBtnText : theme.btnText;

    root.style.setProperty('--active-accent', color);
    root.style.setProperty('--btn-primary-text', btnText);
    root.style.setProperty('--active-accent-glow', `rgba(${rgb}, 0.25)`);
    root.style.setProperty('--active-accent-glow-hover', `rgba(${rgb}, 0.35)`);
    root.style.setProperty('--active-accent-bg-subtle', `rgba(${rgb}, 0.12)`);
    root.style.setProperty('--active-accent-bg-subtle-hover', `rgba(${rgb}, 0.2)`);
    root.style.setProperty('--active-accent-border-subtle', `rgba(${rgb}, 0.2)`);
    root.style.setProperty('--active-accent-border-glow', `rgba(${rgb}, 0.25)`);
    
    root.style.setProperty('--active-accent-orb-1', `rgba(${rgb}, 0.15)`);
    root.style.setProperty('--active-accent-orb-2', `rgba(${rgb}, 0.10)`);
    root.style.setProperty('--active-accent-orb-3', `rgba(${rgb}, 0.08)`);
    
    root.style.setProperty('--active-accent-card-start', `rgba(${rgb}, 0.08)`);
    root.style.setProperty('--active-accent-card-end', `rgba(${rgb}, 0.02)`);
    
    root.style.setProperty('--shadow-glow', isDark ? `0 0 60px rgba(${rgb}, 0.08)` : `0 20px 40px rgba(0, 0, 0, 0.05)`);
}

// Set initial Theme
setTheme(THEMES[0]);

// Handle title click
const heroTitle = document.querySelector('.hero h1');
if (heroTitle) {
    heroTitle.addEventListener('click', () => {
        currentThemeIndex = (currentThemeIndex + 1) % THEMES.length;
        setTheme(THEMES[currentThemeIndex]);
    });
}

// Listen for OS theme changes (Disabled to force dark mode)
/*
if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        setTheme(THEMES[currentThemeIndex]);
    });
}
*/

// Intersection Observer for scroll reveal animations
const revealObserverOptions = {
    root: null,
    rootMargin: '0px',
    threshold: 0.1
};

const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach(entry => {
        if (entry.isIntersecting) {
            entry.target.classList.add('active');
            observer.unobserve(entry.target);
        }
    });
}, revealObserverOptions);

document.querySelectorAll('.reveal').forEach(el => {
    revealObserver.observe(el);
});

// Add reveal class to feedback card for swish effect
document.querySelectorAll('.feedback-card').forEach(el => {
    el.classList.add('reveal');
    revealObserver.observe(el);
});

// Video mute/unmute control
const heroVideo = document.getElementById('hero-vid');
const unmuteBtn = document.getElementById('unmute-btn');
if (heroVideo && unmuteBtn) {
    const unmuteIcon = unmuteBtn.querySelector('.video-control-icon');
    const unmuteLabel = unmuteBtn.querySelector('.video-control-label');

    unmuteBtn.addEventListener('click', () => {
        if (heroVideo.muted) {
            heroVideo.muted = false;
            unmuteIcon.textContent = 'volume_up';
            unmuteLabel.textContent = 'Mute';
        } else {
            heroVideo.muted = true;
            unmuteIcon.textContent = 'volume_off';
            unmuteLabel.textContent = 'Unmute';
        }
    });
}

// Inline Feedback / Bug Report modal backed by /api/sangha-bug
(function initFeedbackModal() {
    const backdrop = document.getElementById('feedback-modal');
    const form = document.getElementById('feedback-form');
    const titleHeading = document.getElementById('feedback-modal-title');
    const closeBtn = document.getElementById('feedback-modal-close');
    const cancelBtn = document.getElementById('feedback-cancel-btn');
    const submitBtn = document.getElementById('feedback-submit-btn');
    const summaryInput = document.getElementById('feedback-title');
    const descInput = document.getElementById('feedback-description');
    const contactInput = document.getElementById('feedback-contact');
    const hpInput = document.getElementById('feedback-website');
    const statusEl = document.getElementById('feedback-status');
    const typeBtns = backdrop ? backdrop.querySelectorAll('.feedback-type-btn') : [];
    const openBtns = document.querySelectorAll('[data-feedback-open]');

    if (!backdrop || !form || !summaryInput || !descInput || !submitBtn) return;

    let kind = 'bug';
    let submitting = false;

    function setKind(nextKind) {
        kind = nextKind === 'feature' ? 'feature' : 'bug';
        if (titleHeading) {
            titleHeading.textContent = kind === 'feature' ? 'Request a feature' : 'Report a bug';
        }
        summaryInput.placeholder =
            kind === 'feature'
                ? 'Short summary of your feature idea'
                : 'Short summary of what happened';
        typeBtns.forEach(btn => {
            const active = btn.getAttribute('data-feedback-kind') === kind;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    }

    function setStatus(msg, cls) {
        if (!statusEl) return;
        statusEl.textContent = msg || '';
        statusEl.classList.remove('is-error', 'is-success');
        if (cls) statusEl.classList.add(cls);
    }

    function openModal(initialKind) {
        setKind(initialKind);
        setStatus('');
        backdrop.hidden = false;
        setTimeout(() => summaryInput.focus(), 30);
    }

    function closeModal() {
        backdrop.hidden = true;
    }

    openBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            openModal(btn.getAttribute('data-feedback-open') || 'bug');
        });
    });

    typeBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            setKind(btn.getAttribute('data-feedback-kind') || 'bug');
        });
    });

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    backdrop.addEventListener('click', e => {
        if (e.target === backdrop) closeModal();
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !backdrop.hidden) closeModal();
    });

    form.addEventListener('submit', async e => {
        e.preventDefault();
        if (submitting) return;

        const rawTitle = summaryInput.value.trim();
        const rawDesc = descInput.value.trim();
        if (rawTitle.length < 3) {
            setStatus('Please enter a short summary (at least 3 characters).', 'is-error');
            summaryInput.focus();
            return;
        }
        if (rawDesc.length < 5) {
            setStatus('Please add a few details (at least 5 characters).', 'is-error');
            descInput.focus();
            return;
        }

        submitting = true;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending…';
        setStatus('');

        try {
            const payload = {
                title: kind === 'feature' ? `[Feature Request] ${rawTitle}` : rawTitle,
                description: rawDesc,
                reporterContact: contactInput ? contactInput.value.trim() : '',
                website: hpInput ? hpInput.value : '',
                appVersion: 'website',
                mode: kind,
                clientType: 'web-landing',
                viewport: `${window.innerWidth}x${window.innerHeight}`
            };
            const resp = await fetch(`${getEventsApiBase()}/api/sangha-bug`, {
                method: 'POST',
                mode: 'cors',
                credentials: 'omit',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await resp.json().catch(() => ({}));
            if (!resp.ok || !data.ok) {
                setStatus(data.error || 'Could not send feedback right now. Please try again.', 'is-error');
                return;
            }
            form.reset();
            setStatus('Thanks! Your feedback was sent straight to Bill.', 'is-success');
        } catch (_) {
            setStatus('Network error sending feedback. Please try again.', 'is-error');
        } finally {
            submitting = false;
            submitBtn.disabled = false;
            submitBtn.textContent = 'Send feedback';
        }
    });
})();
