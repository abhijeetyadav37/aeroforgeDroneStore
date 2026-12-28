// New Year extras: countdown and fireworks. Self-contained, no app state touched.
(() => {
  const label = document.getElementById("nyCountdown");
  const target = new Date(2027, 0, 1).getTime();
  const tick = () => {
    const s = Math.floor((target - Date.now()) / 1000);
    label.textContent =
      s <= 0
        ? "Happy New Year 2027!"
        : `${Math.floor(s / 86400)}d ${Math.floor(s / 3600) % 24}h ${Math.floor(s / 60) % 60}m ${s % 60}s to 2027`;
  };
  tick();
  setInterval(tick, 1000);

  const canvas = document.createElement("canvas");
  canvas.id = "fireworksCanvas";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  const resize = () => {
    canvas.width = innerWidth;
    canvas.height = innerHeight;
  };
  addEventListener("resize", resize);
  resize();

  const button = document.getElementById("toggleFireworksBtn");
  let on = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  let sparks = [];
  const burst = (x, y) => {
    const hue = Math.random() * 360;
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const v = 1 + Math.random() * 2.5;
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, hue });
    }
  };
  const show = () => (button.textContent = `🎆 Fireworks: ${on ? "ON" : "OFF"}`);
  button.addEventListener("click", () => {
    on = !on;
    show();
    if (on) burst(innerWidth / 2, innerHeight / 3);
    else sparks = [];
  });
  show();
  setInterval(() => {
    if (on && !document.hidden)
      burst(innerWidth * (0.1 + Math.random() * 0.8), innerHeight * (0.1 + Math.random() * 0.35));
  }, 2600);
  (function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    sparks = sparks.filter((p) => p.life > 0);
    for (const p of sparks) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.03;
      p.life -= 0.014;
      ctx.fillStyle = `hsla(${p.hue},90%,55%,${Math.max(p.life, 0)})`;
      ctx.fillRect(p.x, p.y, 3, 3);
    }
    requestAnimationFrame(draw);
  })();
})();
