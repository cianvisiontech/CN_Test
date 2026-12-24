import { initNavigation } from './navigation.js';
import { initScrollEffects } from './scroll-effects.js';
import { initPortfolioFilter } from './portfolio-filter.js';
import { initContactForm } from './contact-form.js';
import { initPreviewPlaceholders } from './preview-placeholders.js';
import { initInteractions } from './interactions.js';
import { initMotionEnhancements } from './motion-enhancements.js';
import { initCardVideos } from './card-video.js';

document.documentElement.classList.add('js');
initNavigation();
initMotionEnhancements();
initScrollEffects();
initPortfolioFilter();
initContactForm();
initPreviewPlaceholders();
initInteractions();
initCardVideos();
document.querySelectorAll('[data-year]').forEach(el => el.textContent = new Date().getFullYear());
document.documentElement.classList.add('js-ready');

/* =====================================
   CREATIVE NERDS — SERVICES SLIDER
===================================== */

document.addEventListener("DOMContentLoaded", () => {
  const slider = document.querySelector("[data-services-slider]");
  if (!slider) return;

  const dataElement = document.getElementById("service-slider-data");
  if (!dataElement) return;

  let services;

  try {
    services = JSON.parse(dataElement.textContent);
  } catch (error) {
    console.error("Could not load service slider data:", error);
    return;
  }

  if (!Array.isArray(services) || !services.length) return;

  const indexElement = slider.querySelector("[data-service-index]");
  const titleElement = slider.querySelector("[data-service-title]");
  const descriptionElement = slider.querySelector("[data-service-description]");
  const linkElement = slider.querySelector("[data-service-link]");
  const visualElement = slider.querySelector("[data-service-visual]");
  const visualNumber = slider.querySelector(".services-visual-number");

  if (!indexElement || !titleElement || !descriptionElement ||
      !linkElement || !visualElement || !visualNumber) return;

  const previousArea = slider.querySelector(".services-slider-content");
  const nextArea = slider.querySelector(".services-slider-visual");
  const previousButton = slider.querySelector("[data-service-prev]");
  const nextButton = slider.querySelector("[data-service-next]"); 

  let currentIndex = 0;
  let isAnimating = false;

  function showService(index, direction = 1) {
    if (isAnimating) return;

    isAnimating = true;
    currentIndex = (index + services.length) % services.length;

    const service = services[currentIndex];
    const number = String(currentIndex + 1).padStart(2, "0");

    const content = slider.querySelector(".services-slider-content");

    const animateOut = [
      { opacity: 1, transform: "translateX(0)" },
      { opacity: 0, transform: `translateX(${direction * -25}px)` }
    ];

    content.animate(animateOut, {
      duration: 180,
      easing: "ease-in"
    }).finished.then(() => {
      indexElement.textContent =
        `${number} / ${String(services.length).padStart(2, "0")}`;

      titleElement.textContent = service.title;
      descriptionElement.textContent = service.intro;
      linkElement.href = service.url;

      visualNumber.textContent = number;

      const words = service.title.toUpperCase().split(/\s+/);
      visualElement.textContent = words.join("\n") + ".";

      content.animate([
        { opacity: 0, transform: `translateX(${direction * 30}px)` },
        { opacity: 1, transform: "translateX(0)" }
      ], {
        duration: 450,
        easing: "cubic-bezier(.22,1,.36,1)"
      });

      visualElement.animate([
        { opacity: 0, transform: `translateX(${direction * 45}px) scale(.96)` },
        { opacity: 1, transform: "translateX(0) scale(1)" }
      ], {
        duration: 550,
        easing: "cubic-bezier(.22,1,.36,1)"
      });

      isAnimating = false;
    }).catch(() => {
      isAnimating = false;
    });
  }

// Existing panel click interaction
previousArea.addEventListener("click", event => {
  if (event.target.closest("a")) return;
  showService(currentIndex - 1, -1);
});

nextArea.addEventListener("click", event => {
  if (event.target.closest("button")) return;
  showService(currentIndex + 1, 1);
});

// New arrow button interaction
previousButton.addEventListener("click", () => {
  showService(currentIndex - 1, -1);
});

nextButton.addEventListener("click", () => {
  showService(currentIndex + 1, 1);
});

  showService(0);
});