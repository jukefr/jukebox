// Ribbon nocturnal plum canvas (single-hue violet sky, mist, organic distant lights),
// 160px tactile grain (--grain), and Hallmark slot replacement helper.
(() => {
  const root = document.documentElement;

  window.hallmarkSlots = (map) => {
    for (const [key, val] of Object.entries(map)) {
      const slot = document.querySelector(`[data-slot="${key}"]`);
      if (!slot) continue;
      const img = new Image();
      img.src = typeof val === 'string' ? val : val.src;
      img.alt = (typeof val === 'object' && val.alt) || slot.dataset.alt || '';
      slot.querySelectorAll(':scope > img').forEach((old) => old.remove());
      slot.prepend(img);
    }
  };

  document.querySelectorAll('[data-slot] img').forEach((img) => {
    if (img.complete && !img.naturalWidth) img.remove();
    else img.addEventListener('error', () => img.remove(), { once: true });
  });

  try {
    const tile = document.createElement('canvas');
    tile.width = 160;
    tile.height = 160;
    const g = tile.getContext('2d');
    if (g) {
      const img = g.createImageData(160, 160);
      const data = img.data;
      let seed = 711733;
      for (let i = 0; i < data.length; i += 4) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const v = (seed >>> 24) & 255;
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = 32;
      }
      g.putImageData(img, 0, 0);
      root.style.setProperty('--grain', `url(${tile.toDataURL('image/png')})`);
    }
  } catch {
    // CSS gradient stands on its own.
  }

  const canvas = document.querySelector('.hero__horizon');
  if (!(canvas instanceof HTMLCanvasElement)) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const streaks = [];
  let s = 192837;
  for (let i = 0; i < 56; i += 1) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const x = (s % 10000) / 10000;
    s = (s * 1664525 + 1013904223) >>> 0;
    const y = (s % 8000) / 10000;
    s = (s * 1664525 + 1013904223) >>> 0;
    const len = 16 + (s % 34);
    s = (s * 1664525 + 1013904223) >>> 0;
    const alpha = 0.035 + ((s % 9) / 100);
    streaks.push({ x, y, len, alpha });
  }

  // Organic distant cluster clear of the right-hand instrument panel
  const lights = [
    { x: 0.245, r: 1.4, a: 0.44 },
    { x: 0.252, r: 1.1, a: 0.32 },
    { x: 0.289, r: 1.8, a: 0.68 },
    { x: 0.296, r: 1.2, a: 0.5 },
    { x: 0.309, r: 2.1, a: 0.8 },
    { x: 0.318, r: 1.3, a: 0.54 },
    { x: 0.341, r: 2.3, a: 0.9 },
    { x: 0.347, r: 1.6, a: 0.74 },
    { x: 0.354, r: 1.1, a: 0.46 },
    { x: 0.376, r: 1.9, a: 0.84 },
    { x: 0.383, r: 1.3, a: 0.62 },
    { x: 0.412, r: 2.0, a: 0.78 },
    { x: 0.421, r: 1.2, a: 0.46 },
    { x: 0.448, r: 1.5, a: 0.58 },
    { x: 0.474, r: 1.2, a: 0.4 },
  ];

  const draw = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const horizonY = Math.round(height * 0.89);

    // Single-hue smoked-plum nocturnal sky lift above the horizon
    const skyGlow = ctx.createRadialGradient(
      width * 0.38,
      horizonY - 12,
      20,
      width * 0.38,
      horizonY - 12,
      width * 0.62,
    );
    skyGlow.addColorStop(0, 'rgba(122, 82, 184, 0.30)');
    skyGlow.addColorStop(0.45, 'rgba(68, 44, 108, 0.16)');
    skyGlow.addColorStop(1, 'rgba(17, 12, 24, 0)');
    ctx.fillStyle = skyGlow;
    ctx.fillRect(0, 0, width, horizonY);

    // Delicate diagonal atmospheric light streaks in soft lavender
    ctx.lineWidth = 1;
    for (const st of streaks) {
      const x0 = st.x * width;
      const y0 = st.y * height;
      ctx.strokeStyle = `rgba(210, 190, 246, ${st.alpha})`;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 - 4, y0 + st.len);
      ctx.stroke();
    }

    // Soft distant hills silhouette
    ctx.fillStyle = 'rgba(13, 9, 20, 0.88)';
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.quadraticCurveTo(width * 0.16, horizonY - 20, width * 0.34, horizonY - 4);
    ctx.quadraticCurveTo(width * 0.58, horizonY + 8, width * 0.82, horizonY - 14);
    ctx.quadraticCurveTo(width * 0.93, horizonY - 8, width, horizonY);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();

    // Soft violet horizon haze
    const glowBand = ctx.createRadialGradient(
      width * 0.35,
      horizonY,
      4,
      width * 0.35,
      horizonY,
      Math.min(width * 0.24, 300),
    );
    glowBand.addColorStop(0, 'rgba(194, 153, 255, 0.22)');
    glowBand.addColorStop(0.45, 'rgba(194, 153, 255, 0.07)');
    glowBand.addColorStop(1, 'rgba(194, 153, 255, 0)');
    ctx.fillStyle = glowBand;
    ctx.fillRect(0, 0, width, height);

    // Subtle horizon line
    ctx.strokeStyle = 'rgba(194, 170, 236, 0.20)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, horizonY + 0.5);
    ctx.lineTo(width, horizonY + 0.5);
    ctx.stroke();

    // Softly clustered glowing lavender distant points with diffused reflection
    for (const pt of lights) {
      const px = width * pt.x;
      const halo = ctx.createRadialGradient(px, horizonY - 1, 0, px, horizonY - 1, pt.r * 4.5);
      halo.addColorStop(0, `rgba(204, 166, 255, ${pt.a * 0.52})`);
      halo.addColorStop(1, 'rgba(204, 166, 255, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(px, horizonY - 1, pt.r * 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(236, 222, 255, ${pt.a})`;
      ctx.beginPath();
      ctx.arc(px, horizonY - 1, pt.r, 0, Math.PI * 2);
      ctx.fill();

      const refl = ctx.createRadialGradient(px, horizonY + 6, 0, px, horizonY + 6, pt.r * 3.5);
      refl.addColorStop(0, `rgba(194, 153, 255, ${pt.a * 0.16})`);
      refl.addColorStop(1, 'rgba(194, 153, 255, 0)');
      ctx.fillStyle = refl;
      ctx.fillRect(px - pt.r * 4, horizonY + 1, pt.r * 8, 12);
    }
  };

  draw();
  window.addEventListener('resize', draw, { passive: true });
})();
