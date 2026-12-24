export function initCardVideos() {
  const videos = [...document.querySelectorAll('[data-card-video]')];

  // 3D curved homepage portfolio carousel
  document.querySelectorAll('[data-home-work-slider]').forEach(slider => {
    const cards = [...slider.querySelectorAll('.home-work-card')];
    if (!cards.length) return;

    const section = slider.closest('.home-work-section');
    const prev = section?.querySelector('[data-home-work-prev]');
    const next = section?.querySelector('[data-home-work-next]');

    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

    let position = 0;
    let activeIndex = 0;
    let frame = 0;
    let dragging = false;
    let dragged = false;
    let startX = 0;
    let startPosition = 0;
    let suppressClick = false;

    const wrap = value => {
      const count = cards.length;
      return ((value % count) + count) % count;
    };

    const delta = value => {
      const count = cards.length;
      let result = ((value % count) + count) % count;
      if (result > count / 2) result -= count;
      return result;
    };

    const stepSize = () => {
      const width = cards[0].getBoundingClientRect().width;
      return Math.max(220, width * 0.78);
    };

    const update = () => {
      frame = 0;

      const mobile = slider.clientWidth < 600;
      const radius = mobile ? 300 : 760;
      const gap = mobile ? 0.72 : 0.82;

      let nearest = Infinity;

      cards.forEach((card, index) => {
        const distance = delta(index - position);
        const angle = distance * gap;
        const x = Math.sin(angle) * radius;
        const z = (Math.cos(angle) - 1) * radius;
        const visible = Math.abs(distance) < 2.7;
        const opacity = visible
          ? 1 - Math.max(0, Math.abs(distance) - 1) * 0.3
          : 0;

        card.style.transform =
          `translate(-50%, -50%) translate3d(${x}px, 0, ${z}px) rotateY(${-angle * 180 / Math.PI}deg)`;

        card.style.opacity = String(opacity);
        card.style.zIndex = String(100 - Math.round(Math.abs(distance) * 10));
        card.style.filter =
          ``;

        card.style.pointerEvents = visible ? 'auto' : 'none';
        card.setAttribute('aria-hidden', String(!visible));
        card.setAttribute('aria-current', String(Math.abs(distance) < 0.01));
        card.inert = !visible;

        card.classList.toggle('is-active', Math.abs(distance) < 0.01);
        card.classList.toggle(
          'is-near',
          Math.abs(distance) >= 0.01 && Math.abs(distance) < 1.05
        );

        if (Math.abs(distance) < nearest) {
          nearest = Math.abs(distance);
          activeIndex = index;
        }
      });
    };

    const requestUpdate = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    const goTo = index => {
      position = wrap(index);
      requestUpdate();
    };

    const settle = () => {
      position = wrap(Math.round(position));
      requestUpdate();
    };

    // Previous and next controls
    prev?.addEventListener('click', () => goTo(Math.round(position) - 1));
    next?.addEventListener('click', () => goTo(Math.round(position) + 1));

    // Mouse, touch and pen dragging — works directly on cards, images and videos
    slider.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;

      dragging = true;
      dragged = false;
      startX = event.clientX;
      startPosition = position;

      slider.setPointerCapture(event.pointerId);
      slider.classList.add('is-dragging');
    });

    slider.addEventListener('pointermove', event => {
      if (!dragging) return;

      const movement = event.clientX - startX;

      if (Math.abs(movement) > 5) dragged = true;

      if (dragged) {
        position = startPosition - movement / stepSize();
        requestUpdate();
        event.preventDefault();
      }
    });

    const endDrag = event => {
      if (!dragging) return;

      dragging = false;

      if (slider.hasPointerCapture(event.pointerId)) {
        slider.releasePointerCapture(event.pointerId);
      }

      slider.classList.remove('is-dragging');

      if (dragged) {
        suppressClick = true;
        settle();

        setTimeout(() => {
          suppressClick = false;
        }, 250);
      }
    };

    slider.addEventListener('pointerup', endDrag);
    slider.addEventListener('pointercancel', endDrag);

    slider.addEventListener('click', event => {
      if (suppressClick) {
        event.preventDefault();
        event.stopPropagation();
      }
    }, true);

    // Keyboard navigation
    slider.addEventListener('keydown', event => {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        goTo(Math.round(position) + 1);
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goTo(Math.round(position) - 1);
      }

      if (event.key === 'Home') {
        event.preventDefault();
        goTo(0);
      }

      if (event.key === 'End') {
        event.preventDefault();
        goTo(cards.length - 1);
      }
    });

    // Keep the carousel correctly positioned after resizing
    const resizeObserver = new ResizeObserver(requestUpdate);
    resizeObserver.observe(slider);

    update();

 // Automatic carousel movement
    let autoplayTimer = null;

    const stopAutoplay = () => {
      clearInterval(autoplayTimer);
      autoplayTimer = null;
    };

    const startAutoplay = () => {
      if (
        reducedMotion ||
        cards.length < 2 ||
        autoplayTimer ||
        document.hidden
      ) return;

      autoplayTimer = setInterval(() => {
        if (!dragging && !slider.matches(':hover')) {
          goTo(Math.round(position) + 1);
        }
      }, 2500);
    };

    slider.addEventListener('mouseenter', stopAutoplay);
    slider.addEventListener('mouseleave', startAutoplay);

    slider.addEventListener('pointerdown', stopAutoplay);

    slider.addEventListener('pointerup', () => {
      if (!slider.matches(':hover')) startAutoplay();
    });

    slider.addEventListener('pointercancel', () => {
      if (!slider.matches(':hover')) startAutoplay();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopAutoplay();
      else startAutoplay();
    });

    startAutoplay();
  });

 // Video playback
  if (!videos.length || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  const play = video => {
    video.loop = true;
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;

    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('loop', '');

    if (video.ended) {
      video.currentTime = 0;
    }

    const promise = video.play();

    if (promise) {
      promise.then(() => {
        video.closest('.project-visual, .home-work-media')
          ?.classList.add('is-playing');
      }).catch(error => {
        console.warn('Video playback failed:', error);
      });
    }
  };

  const pause = video => {
    video.pause();
    video.closest('.project-visual, .home-work-media')
      ?.classList.remove('is-playing');
  };

  const homeVideos = videos.filter(video =>
    video.hasAttribute('data-home-card-video')
  );

  const projectVideos = videos.filter(video =>
    !video.hasAttribute('data-home-card-video')
  );

  // Homepage: keep all portfolio videos looping
  homeVideos.forEach(video => {
    video.loop = true;
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;

    video.setAttribute('loop', '');
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');

    video.addEventListener('ended', () => {
      video.currentTime = 0;
      play(video);
    });

    play(video);
  });

  // Project listing cards
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    projectVideos.forEach(video => {
      const card = video.closest('.project-card');

      card?.addEventListener('pointerenter', () => play(video));
      card?.addEventListener('pointerleave', () => pause(video));
    });
  } else if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          play(entry.target);
        } else {
          pause(entry.target);
        }
      });
    }, { threshold: 0.6 });

    projectVideos.forEach(video => observer.observe(video));
  }
}