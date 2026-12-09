// MeshTexas instance branding for this CoreScope build.
//
// Replaces upstream's default navbar wordmark, its narrow-screen mark and the
// home-page hero logo with the approved MeshTexas artwork. Upstream's own
// elements stay in the DOM (brand.css hides them) so upstream code that
// targets .brand-logo / .brand-mark-only / .home-hero-logo keeps working.
//
// Header: Inline Lone Star · Larger emblem, light or dark artwork chosen from
// the navbar's actual background colour, with the approved packet animation
// (packet-motion.mjs, unchanged from meshtexas.org). The animation stops for
// prefers-reduced-motion, hidden tabs and when the header logo is not shown
// (narrow screens, the Live Map embed).
import { createPacketRenderer } from "./packet-motion.mjs";

const BASE = new URL(".", import.meta.url).href;
const SVG_NS = "http://www.w3.org/2000/svg";
const ART = {
  light: BASE + "logo-inline-star-large-light.webp",
  dark: BASE + "logo-inline-star-large-dark.webp",
};
// Soft blue halo around the Texas shape only (made from the artwork's emblem
// pixels, drawn underneath it), so the dark navy state reads on dark navbars.
const GLOW = BASE + "logo-inline-star-large-glow.webp";
// The three mesh chains the packet travels, and where they sit on the
// Inline Lone Star · Larger emblem artwork (same values as the approved
// gallery at meshtexas.org/previews/logo-review.html).
const ROUTES = [
  [[165, 330], [238, 367], [330, 354], [325, 400], [386, 450], [451, 468], [449, 520], [485, 583]],
  [[303, 130], [345, 172], [384, 230], [374, 270], [352, 294]],
  [[592, 318], [513, 358], [538, 398], [507, 432]],
];
const ROUTE_TRANSFORM = "translate(659 -7) scale(.65)";
// The artwork is 1920×450 in these units; the viewBox trims its transparent
// margin so the logo fills the navbar's existing 36px logo height.
const VIEWBOX = "92 32 1724 386";

function svgEl(name, attrs, parent) {
  const el = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (parent) parent.appendChild(el);
  return el;
}

function buildLogo(className, withMotion) {
  const svg = svgEl("svg", {
    class: className,
    viewBox: VIEWBOX,
    preserveAspectRatio: "xMidYMid meet",
    "aria-hidden": "true",
    focusable: "false",
  });
  const glow = svgEl("image", { class: "mt-logo-glow", width: 1920, height: 450 }, svg);
  const image = svgEl("image", { width: 1920, height: 450 }, svg);
  let motion = null;
  if (withMotion) {
    svg.setAttribute("data-paths", JSON.stringify(ROUTES));
    const g = svgEl("g", { transform: ROUTE_TRANSFORM }, svg);
    const route = svgEl("path", { class: "mt-motion-route", fill: "none" }, g);
    const trail = svgEl("path", { class: "mt-motion-trail" }, g);
    const packet = svgEl("g", { class: "mt-motion-packet" }, g);
    svgEl("rect", { x: -9, y: -9, width: 18, height: 18, rx: 5 }, packet);
    motion = { route, trail, packet };
  }
  return { svg, image, glow, motion };
}

// Relative luminance of a CSS colour, or null when it can't be read.
const probe = document.createElement("canvas").getContext("2d");
function luminance(color) {
  if (!color || !probe) return null;
  probe.fillStyle = "#000";
  probe.fillStyle = color;
  const v = probe.fillStyle;
  let r, g, b, a = 1;
  if (v[0] === "#") {
    r = parseInt(v.slice(1, 3), 16); g = parseInt(v.slice(3, 5), 16); b = parseInt(v.slice(5, 7), 16);
  } else {
    const m = v.match(/[\d.]+/g);
    if (!m || m.length < 3) return null;
    [r, g, b] = m.map(Number); if (m.length > 3) a = Number(m[3]);
  }
  if (a < 0.5) return null;
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

// "dark" when the nearest painted background behind el is dark.
function toneBehind(el, cssVar) {
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const cs = getComputedStyle(n);
    const l = luminance(cs.backgroundColor) ??
      (cssVar ? luminance(cs.getPropertyValue(cssVar).trim()) : null);
    if (l !== null) return l < 0.35 ? "dark" : "light";
  }
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function setArt(image, tone) {
  const href = ART[tone];
  if (image.getAttribute("href") !== href) image.setAttribute("href", href);
  const glow = image.previousElementSibling;
  if (glow && glow.classList.contains("mt-logo-glow")) {
    if (tone === "dark") {
      if (glow.getAttribute("href") !== GLOW) glow.setAttribute("href", GLOW);
      glow.style.display = "";
    } else {
      glow.style.display = "none";
    }
  }
}

// ── Navbar ──
const brand = document.querySelector(".top-nav .nav-brand");
let header = null;
let render = null;
if (brand) {
  header = buildLogo("mt-brand-logo", true);
  brand.insertBefore(header.svg, brand.firstChild);
  render = createPacketRenderer(header.svg, header.motion);

  const mark = document.createElement("picture");
  mark.className = "mt-brand-mark";
  mark.innerHTML =
    '<source media="(max-width: 400px) and (prefers-reduced-motion: no-preference)" ' +
    'srcset="' + BASE + 'emblem-animated.webp" type="image/webp">' +
    '<img src="' + BASE + 'emblem-64.png" width="32" height="32" alt="" decoding="async">';
  brand.insertBefore(mark, header.svg.nextSibling);
}

// ── Home hero ──
function brandHero() {
  const upstream = document.querySelector(".home-hero .home-hero-logo");
  if (!upstream) return;
  const hero = upstream.parentElement;
  let ours = hero.querySelector(".mt-home-hero-logo");
  if (!ours) {
    ours = buildLogo("mt-home-hero-logo", false).svg;
    hero.insertBefore(ours, upstream);
  }
  setArt(ours.querySelector("image:not(.mt-logo-glow)"), toneBehind(hero, "--content-bg"));
}

// ── Tone, theme and motion ──
function applyTones() {
  if (header) setArt(header.image, toneBehind(document.querySelector(".top-nav"), "--nav-bg"));
  brandHero();
}

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let elapsed = 0, last = 0, raf = 0;
function frame(now) {
  if (last) elapsed += Math.min(now - last, 100);
  last = now;
  render(elapsed);
  raf = requestAnimationFrame(frame);
}
function syncMotion() {
  if (!render) return;
  cancelAnimationFrame(raf);
  raf = 0;
  last = 0;
  render(elapsed, false);
  const shown = header.svg.getClientRects().length > 0;
  if (shown && !reduced.matches && !document.hidden) raf = requestAnimationFrame(frame);
}

applyTones();
syncMotion();

// Theme toggle and customizer edits change data-theme / inline CSS variables.
new MutationObserver(() => { applyTones(); syncMotion(); })
  .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style", "class"] });
// The SPA re-renders the home page on navigation.
const app = document.getElementById("app");
if (app) new MutationObserver(brandHero).observe(app, { childList: true, subtree: true });
document.addEventListener("visibilitychange", syncMotion);
reduced.addEventListener("change", syncMotion);
addEventListener("resize", syncMotion);
