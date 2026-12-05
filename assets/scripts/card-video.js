export function initCardVideos() {
  const videos = [...document.querySelectorAll('[data-card-video]')];
  document.querySelectorAll('[data-home-work-slider]').forEach(slider => {
    const cards = [...slider.querySelectorAll('.home-work-card')];
    if (!cards.length) return;
    const firstCard = cards[0];
    const cardOffset = card => card.offsetLeft - firstCard.offsetLeft;
    let activeFrame = 0;
    let activeIndex = 0;
    const updateActive = () => {
      activeFrame = 0;
      const focus = slider.scrollLeft + firstCard.offsetWidth / 2;
      let nearestDistance = Infinity;
      const range = Math.max(260, slider.clientWidth * .72);
      cards.forEach((card,index) => {
        const distance = cardOffset(card) + card.offsetWidth / 2 - focus;
        const normalized = Math.max(-2.1, Math.min(2.1, distance / range));
        const abs = Math.abs(normalized);
        card.style.setProperty('--card-rotate', `${normalized * -34}deg`);
        card.style.setProperty('--card-z', `${abs < .12 ? ACTIVE_Z : Math.max(-245, 90 - abs * 190)}px`);
        card.style.setProperty('--card-y', `${Math.min(38, abs * 25)}px`);
        card.style.setProperty('--card-scale', `${abs < .12 ? ACTIVE_SCALE : Math.max(.72, 1 - abs * .17)}`);
        card.style.setProperty('--card-x', `${normalized * -7}px`);
        card.style.setProperty('--card-opacity', `${Math.max(.38, 1 - abs * .28)}`);
        card.style.zIndex = String(100 - Math.round(abs * 20));
        card.classList.toggle('is-active', abs < .34);
        card.classList.toggle('is-near', abs >= .34 && abs < 1.05);
        if (abs < nearestDistance) { activeIndex = index; nearestDistance = abs; }
      });
    };
    // Keep the enlarged front card flush with the slider's left edge instead of clipping it,
    // and leave room on the right so the last project can also reach the front position.
    const ACTIVE_Z = 145, ACTIVE_SCALE = 1.08;
    const fitInsets = () => {
      const width = firstCard.offsetWidth;
      const perspective = parseFloat(getComputedStyle(slider).perspective) || 1600;
      const originX = slider.clientWidth / 2;
      const start = Math.ceil(originX * ACTIVE_Z / perspective + (ACTIVE_SCALE - 1) * width / 2) + 2;
      const end = Math.max(start, slider.clientWidth - cards[cards.length - 1].offsetWidth - start);
      slider.style.setProperty('--work-start', `${start}px`);
      slider.style.setProperty('--work-end', `${end}px`);
    };
    fitInsets();
    const requestActiveUpdate = () => {if(!activeFrame)activeFrame=requestAnimationFrame(updateActive);};
    // Snapping is done here rather than with CSS scroll-snap: the overlapping, transformed
    // cards give the browser snap points that disagree with the left-aligned positions.
    let targetIndex = null;
    const goToCard = index => {
      targetIndex = Math.max(0, Math.min(cards.length - 1, index));
      slider.scrollTo({left:cardOffset(cards[targetIndex]),behavior:'smooth'});
    };
    const settle = () => {
      if (slider.classList.contains('is-dragging')) return;
      updateActive();
      const index = targetIndex ?? activeIndex;
      targetIndex = null;
      if (Math.abs(slider.scrollLeft - cardOffset(cards[index])) > 1) goToCard(index);
    };
    let settleTimer = 0;
    slider.addEventListener('scroll',()=>{requestActiveUpdate();clearTimeout(settleTimer);settleTimer=setTimeout(settle,160);},{passive:true});
    addEventListener('resize',()=>{fitInsets();requestActiveUpdate();},{passive:true});
    addEventListener('load',requestActiveUpdate,{once:true});
    updateActive();

    let dragStartX=0, dragStartScroll=0, dragged=false;
    slider.addEventListener('pointerdown',event=>{
      if(event.pointerType!=='mouse'||event.button!==0)return;
      dragStartX=event.clientX;dragStartScroll=slider.scrollLeft;dragged=false;
      slider.setPointerCapture(event.pointerId);slider.classList.add('is-dragging');
    });
    slider.addEventListener('pointermove',event=>{
      if(!slider.hasPointerCapture(event.pointerId))return;
      const delta=event.clientX-dragStartX;
      if(Math.abs(delta)>5)dragged=true;
      if(dragged){slider.scrollLeft=dragStartScroll-delta;event.preventDefault();}
    });
    const endDrag=event=>{if(!slider.hasPointerCapture(event.pointerId))return;slider.releasePointerCapture(event.pointerId);slider.classList.remove('is-dragging');if(dragged)slider.dataset.suppressClick='true';settle();};
    slider.addEventListener('pointerup',endDrag);
    slider.addEventListener('pointercancel',endDrag);
    slider.addEventListener('click',event=>{if(slider.dataset.suppressClick){event.preventDefault();event.stopPropagation();delete slider.dataset.suppressClick;}},true);

    slider.closest('.home-work-section')?.querySelector('[data-home-work-prev]')?.addEventListener('click', () => goToCard((targetIndex ?? activeIndex) - 1));
    slider.closest('.home-work-section')?.querySelector('[data-home-work-next]')?.addEventListener('click', () => goToCard((targetIndex ?? activeIndex) + 1));
    slider.addEventListener('keydown', event => {
      if(event.key==='ArrowRight'){event.preventDefault();goToCard((targetIndex ?? activeIndex) + 1);}
      if(event.key==='ArrowLeft'){event.preventDefault();goToCard((targetIndex ?? activeIndex) - 1);}
    });
  });
  if (!videos.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const play = video => video.play().then(() => video.closest('.project-visual, .home-work-media')?.classList.add('is-playing')).catch(() => {});
  const pause = video => {
    video.pause();
    video.closest('.project-visual, .home-work-media')?.classList.remove('is-playing');
  };
  const homeVideos = videos.filter(video => video.hasAttribute('data-home-card-video'));
  if (homeVideos.length && 'IntersectionObserver' in window) {
    const homeObserver = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) play(entry.target);
      else pause(entry.target);
    }), {threshold:.25});
    homeVideos.forEach(video => homeObserver.observe(video));
  }
  const projectVideos = videos.filter(video => !video.hasAttribute('data-home-card-video'));
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    projectVideos.forEach(video => {
      const card = video.closest('.project-card');
      card?.addEventListener('pointerenter', () => play(video));
      card?.addEventListener('pointerleave', () => pause(video));
    });
  } else {
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) play(entry.target);
      else pause(entry.target);
    }), {threshold:.6});
    projectVideos.forEach(video => observer.observe(video));
  }
}
