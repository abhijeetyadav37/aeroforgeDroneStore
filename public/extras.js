(() => {
  const add = (tag, cls, text) => document.body.appendChild(Object.assign(document.createElement(tag), { className: cls, textContent: text || "" }));
  const bar = add("div", "xbar");
  const top = add("button", "xtop", "↑");
  const off = add("div", "xoff", "You are offline. Check your connection.");
  top.type = "button";
  top.setAttribute("aria-label", "Back to top");
  top.onclick = () => scrollTo({ top: 0, behavior: "smooth" });
  const onScroll = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`;
    top.hidden = scrollY < 400;
  };
  const onNetwork = () => (off.hidden = navigator.onLine);
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("online", onNetwork);
  addEventListener("offline", onNetwork);
  onScroll();
  onNetwork();
})();
