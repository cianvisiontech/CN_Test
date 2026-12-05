export function initCardVideos() {
  const videos = [...document.querySelectorAll('[data-card-video]')];
  document.querySelectorAll('[data-home-work-slider]').forEach(slider => {
    const cards = [...slider.querySelectorAll('.home-work-card')];
    const step = () => Math.max(280, (cards[0]?.getBoundingClientRect().width || slider.clientWidth * .78) * .88);
    let activeFrame = 0;
    const updateActive = () => {
      activeFrame = 0;
      const center = slider.getBoundingClientRect().left + slider.clientWidth / 2;
      let nearest = 0;
      let nearestDistance = Infinity;
      cards.forEach((card,index) => {
        const rect = card.getBoundingClientRect();
        const distance = Math.abs(rect.left + rect.width / 2 - center);
        if(distance < nearestDistance){nearest=index;nearestDistance=distance;}
      });
      cards.forEach((card,index) => {
        card.classList.toggle('is-active',index===nearest);
        card.classList.toggle('is-near',Math.abs(index-nearest)===1);
      });
    };
    const requestActiveUpdate = () => {if(!activeFrame)activeFrame=requestAnimationFrame(updateActive);};
    slider.addEventListener('scroll',requestActiveUpdate,{passive:true});
    addEventListener('resize',requestActiveUpdate,{passive:true});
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
    const endDrag=event=>{if(!slider.hasPointerCapture(event.pointerId))return;slider.releasePointerCapture(event.pointerId);slider.classList.remove('is-dragging');if(dragged)slider.dataset.suppressClick='true';};
    slider.addEventListener('pointerup',endDrag);
    slider.addEventListener('pointercancel',endDrag);
    slider.addEventListener('click',event=>{if(slider.dataset.suppressClick){event.preventDefault();event.stopPropagation();delete slider.dataset.suppressClick;}},true);

    slider.closest('.home-work-section')?.querySelector('[data-home-work-prev]')?.addEventListener('click', () => slider.scrollBy({left:-step(),behavior:'smooth'}));
    slider.closest('.home-work-section')?.querySelector('[data-home-work-next]')?.addEventListener('click', () => slider.scrollBy({left:step(),behavior:'smooth'}));
    slider.addEventListener('keydown', event => {
      if(event.key==='ArrowRight'){event.preventDefault();slider.scrollBy({left:step(),behavior:'smooth'});}
      if(event.key==='ArrowLeft'){event.preventDefault();slider.scrollBy({left:-step(),behavior:'smooth'});}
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
