import type { CarouselStructure, FontStyle } from "@/lib/carousel/types";

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace("#", "").padEnd(6, "0");
  return {
    r: parseInt(clean.substring(0, 2), 16),
    g: parseInt(clean.substring(2, 4), 16),
    b: parseInt(clean.substring(4, 6), 16),
  };
}

function darkenHex(hex: string, factor: number): string {
  const { r, g, b } = hexToRgb(hex);
  const d = (v: number) =>
    Math.max(0, Math.round(v * (1 - factor)))
      .toString(16)
      .padStart(2, "0");
  return `#${d(r)}${d(g)}${d(b)}`;
}

function googleFontsUrl(fontStyle: FontStyle): string {
  const map: Record<FontStyle, string> = {
    modern:
      "https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap",
    editorial:
      "https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700&family=Inter:wght@400;500&display=swap",
    bold: "https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;600;700&display=swap",
    rounded:
      "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700&display=swap",
  };
  return map[fontStyle];
}

function fontFamilyCss(fontStyle: FontStyle): { heading: string; body: string } {
  const map: Record<FontStyle, { heading: string; body: string }> = {
    modern: { heading: "'Inter', system-ui, sans-serif", body: "'Inter', system-ui, sans-serif" },
    editorial: {
      heading: "'Playfair Display', Georgia, serif",
      body: "'Inter', system-ui, sans-serif",
    },
    bold: {
      heading: "'Space Grotesk', system-ui, sans-serif",
      body: "'Space Grotesk', system-ui, sans-serif",
    },
    rounded: {
      heading: "'Plus Jakarta Sans', system-ui, sans-serif",
      body: "'Plus Jakarta Sans', system-ui, sans-serif",
    },
  };
  return map[fontStyle];
}

const SWIPE_ARROW_SVG = `<svg width="28" height="28" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="14" cy="14" r="14" fill="rgba(0,0,0,0.25)"/>
  <path d="M11.5 9.5L16.5 14L11.5 18.5" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const IG_HEART_SVG = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`;
const IG_COMMENT_SVG = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`;
const IG_SHARE_SVG = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>`;
const IG_BOOKMARK_SVG = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`;

export function renderCarouselHtml(structure: CarouselStructure): string {
  const { design, slides } = structure;
  const { brandColor, fontStyle, brandName, handle } = design;

  const { r, g, b } = hexToRgb(brandColor);
  const BRAND_DARK = darkenHex(brandColor, 0.25);
  const LIGHT_BG = "#FAFAF9";
  const DARK_BG = "#111110";
  const fonts = fontFamilyCss(fontStyle);
  const total = slides.length;

  const slidesHtml = slides
    .map((slide, i) => {
      const bg = slide.darkBackground ? DARK_BG : LIGHT_BG;
      const textColor = slide.darkBackground ? "#F5F4F0" : "#111110";
      const mutedColor = slide.darkBackground ? "rgba(245,244,240,0.55)" : "rgba(17,17,16,0.5)";
      const tagColor = slide.darkBackground ? `rgba(${r},${g},${b},0.85)` : brandColor;
      const progressPct = ((i + 1) / total) * 100;

      const swipeArrow =
        i < total - 1
          ? `<div class="swipe-arrow">${SWIPE_ARROW_SVG}</div>`
          : "";

      return `
    <div class="slide" data-index="${i}" style="background:${bg};">
      <div class="slide-inner">
        <span class="tag-label" style="color:${tagColor};font-family:${fonts.body};">${slide.tagLabel}</span>
        <h2 class="heading" style="color:${textColor};font-family:${fonts.heading};">${slide.heading}</h2>
        <p class="body-text" style="color:${mutedColor};font-family:${fonts.body};">${slide.body}</p>
      </div>
      ${i === 0 ? `<div class="brand-lock" style="font-family:${fonts.heading};color:${textColor};opacity:0.35;">${brandName}</div>` : ""}
      ${i === total - 1 ? `<div class="cta-handle" style="font-family:${fonts.heading};color:${tagColor};">${handle}</div>` : ""}
      ${swipeArrow}
      <div class="progress-bar">
        <div class="progress-fill" style="width:${progressPct}%;background:${brandColor};"></div>
      </div>
    </div>`;
    })
    .join("\n");

  const dotsHtml = slides
    .map(
      (_, i) =>
        `<div class="dot${i === 0 ? " active" : ""}" data-index="${i}" style="--brand:${brandColor};"></div>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=420, initial-scale=1">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${googleFontsUrl(fontStyle)}" rel="stylesheet">
<style>
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
body { background: #E8E8E8; display: flex; justify-content: center; align-items: flex-start; min-height: 100vh; padding: 24px 0; }

.ig-frame {
  width: 420px;
  background: #fff;
  border-radius: 4px;
  overflow: hidden;
  box-shadow: 0 4px 32px rgba(0,0,0,0.14);
  user-select: none;
}

/* IG Header */
.ig-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid #F0EFEB;
}
.ig-avatar {
  width: 32px; height: 32px;
  border-radius: 50%;
  background: linear-gradient(135deg, #f09433 0%, #e6683c 25%, #dc2743 50%, #cc2366 75%, #bc1888 100%);
  flex-shrink: 0;
  display: flex; align-items: center; justify-content: center;
  font-size: 13px; font-weight: 700; color: #fff;
  font-family: ${fonts.heading};
}
.ig-handle {
  flex: 1;
  font-size: 13px;
  font-weight: 600;
  color: #111;
  font-family: ${fonts.body};
}
.ig-more { color: #666; }

/* Media container */
.ig-media {
  position: relative;
  width: 420px;
  height: 525px;
  overflow: hidden;
}

/* Carousel track */
.carousel-track {
  display: flex;
  width: ${total * 420}px;
  height: 525px;
  transition: transform 0.32s cubic-bezier(0.4, 0, 0.2, 1);
  will-change: transform;
  cursor: grab;
}
.carousel-track.dragging { cursor: grabbing; transition: none; }

/* Individual slide */
.slide {
  width: 420px;
  height: 525px;
  flex-shrink: 0;
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.slide-inner {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 36px 36px 52px;
  gap: 14px;
}
.tag-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
}
.heading {
  font-size: 28px;
  font-weight: 700;
  line-height: 1.22;
  letter-spacing: -0.01em;
}
.body-text {
  font-size: 15px;
  line-height: 1.65;
  font-weight: 400;
}
.brand-lock {
  position: absolute;
  bottom: 54px;
  right: 28px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.cta-handle {
  position: absolute;
  bottom: 56px;
  left: 36px;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.01em;
}
.swipe-arrow {
  position: absolute;
  right: 14px;
  top: 50%;
  transform: translateY(-50%);
  opacity: 0.85;
  pointer-events: none;
}
.progress-bar {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 100%;
  height: 3px;
  background: rgba(128,128,128,0.18);
}
.progress-fill {
  height: 100%;
  border-radius: 0 2px 2px 0;
  transition: width 0.3s ease;
}

/* Slide count badge */
.slide-count {
  position: absolute;
  top: 12px;
  right: 14px;
  background: rgba(0,0,0,0.4);
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: 20px;
  font-family: ${fonts.body};
  pointer-events: none;
}

/* IG Actions */
.ig-actions {
  display: flex;
  align-items: center;
  padding: 10px 14px 6px;
  gap: 14px;
}
.ig-action-btn {
  background: none;
  border: none;
  cursor: pointer;
  color: #111;
  padding: 2px;
  display: flex;
  align-items: center;
}
.ig-action-btn:hover { opacity: 0.65; }
.ig-bookmark { margin-left: auto; }

/* Dots */
.ig-dots {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 4px;
  padding: 2px 0 8px;
}
.dot {
  width: 6px; height: 6px;
  border-radius: 50%;
  background: #ccc;
  transition: background 0.2s, transform 0.2s;
  cursor: pointer;
}
.dot.active {
  background: var(--brand, ${brandColor});
  transform: scale(1.2);
}
</style>
</head>
<body>
<div class="ig-frame">
  <div class="ig-header">
    <div class="ig-avatar">${brandName.charAt(0).toUpperCase()}</div>
    <span class="ig-handle">${handle}</span>
    <svg class="ig-more" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>
  </div>

  <div class="ig-media">
    <div class="carousel-track" id="track">
      ${slidesHtml}
    </div>
    <div class="slide-count" id="count">1 / ${total}</div>
  </div>

  <div class="ig-actions">
    <button class="ig-action-btn">${IG_HEART_SVG}</button>
    <button class="ig-action-btn">${IG_COMMENT_SVG}</button>
    <button class="ig-action-btn">${IG_SHARE_SVG}</button>
    <button class="ig-action-btn ig-bookmark">${IG_BOOKMARK_SVG}</button>
  </div>
  <div class="ig-dots" id="dots">${dotsHtml}</div>
</div>

<script>
(function() {
  const track = document.getElementById('track');
  const dots = document.querySelectorAll('.dot');
  const countEl = document.getElementById('count');
  const total = ${total};
  let current = 0;
  let isDragging = false;
  let startX = 0;
  let dragStartTime = 0;

  function goTo(index) {
    current = Math.max(0, Math.min(index, total - 1));
    track.style.transform = 'translateX(-' + (current * 420) + 'px)';
    dots.forEach(function(dot, i) { dot.classList.toggle('active', i === current); });
    if (countEl) countEl.textContent = (current + 1) + ' / ' + total;
  }

  window.goToSlide = goTo;

  dots.forEach(function(dot) {
    dot.addEventListener('click', function() { goTo(parseInt(dot.dataset.index, 10)); });
  });

  track.addEventListener('mousedown', function(e) {
    isDragging = true;
    startX = e.clientX;
    dragStartTime = Date.now();
    track.classList.add('dragging');
  });
  document.addEventListener('mousemove', function(e) {
    if (!isDragging) return;
    var diff = e.clientX - startX;
    track.style.transform = 'translateX(' + (-current * 420 + diff) + 'px)';
  });
  document.addEventListener('mouseup', function(e) {
    if (!isDragging) return;
    isDragging = false;
    track.classList.remove('dragging');
    track.style.transition = 'transform 0.32s cubic-bezier(0.4,0,0.2,1)';
    var diff = e.clientX - startX;
    if (Math.abs(diff) > 60) { goTo(diff < 0 ? current + 1 : current - 1); }
    else { goTo(current); }
  });

  track.addEventListener('touchstart', function(e) {
    startX = e.touches[0].clientX;
    dragStartTime = Date.now();
  }, { passive: true });
  track.addEventListener('touchend', function(e) {
    var diff = e.changedTouches[0].clientX - startX;
    if (Math.abs(diff) > 40) { goTo(diff < 0 ? current + 1 : current - 1); }
  });
})();
</script>
</body>
</html>`;
}
