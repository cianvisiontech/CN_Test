export function initCardVideos() {
  const videos = [...document.querySelectorAll('[data-card-video]')];
  document.querySelectorAll('[data-home-work-slider]').forEach(slider => {
    const step = () => Math.max(280, slider.clientWidth * .78);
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
