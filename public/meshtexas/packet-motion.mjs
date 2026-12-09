export const PACKET_SPEED = 140;
export const PULSE_MS = 800;
export const PAUSE_MS = 4000;
export function routeLength(points) {
  return points
    .slice(1)
    .reduce(
      (n, p, i) => n + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]),
      0,
    );
}
export function constantMotion(elapsed, lengths) {
  const times = lengths.map((n) => (n / PACKET_SPEED) * 1000);
  const total = times.reduce((n, t) => n + t + PULSE_MS + PAUSE_MS, 0);
  let phase = ((elapsed % total) + total) % total;
  let chain = 0;
  while (
    chain < times.length - 1 &&
    phase >= times[chain] + PULSE_MS + PAUSE_MS
  )
    phase -= times[chain++] + PULSE_MS + PAUSE_MS;
  const travel = times[chain];
  return {
    chain,
    moving: phase < travel,
    progress: Math.min(phase / travel, 1),
    pulse:
      phase >= travel && phase < travel + PULSE_MS
        ? (phase - travel) / PULSE_MS
        : null,
    travel,
    total,
  };
}
export function createPacketRenderer(svg, { route, trail, packet }) {
  const chains = JSON.parse(svg.getAttribute("data-paths"));
  const lengths = chains.map(routeLength);
  const parent = packet.parentNode;
  const add = (name, attrs, before = packet) => {
    const e = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attrs))
      e.setAttribute(key, String(value));
    parent.insertBefore(e, before);
    return e;
  };
  const edge = add(
    "path",
    {
      fill: "none",
      stroke: "#071426",
      "stroke-width": 26,
      "stroke-linecap": "round",
    },
    trail,
  );
  const core = add("path", {
    fill: "none",
    stroke: "#ffe1a3",
    "stroke-width": 8,
    "stroke-linecap": "round",
  });
  const pulse = add("circle", {
    fill: "none",
    stroke: "#ff9a32",
    "stroke-width": 8,
  });
  trail.style.stroke = "#ff9a32";
  trail.style.strokeWidth = "12";
  trail.style.opacity = "1";
  const rect = packet.querySelector("rect");
  for (const [key, value] of Object.entries({
    x: -14,
    y: -14,
    width: 28,
    height: 28,
    rx: 7,
    fill: "#ff7900",
    stroke: "#fff4dc",
    "stroke-width": 3,
  }))
    rect.setAttribute(key, String(value));
  packet.style.filter = "drop-shadow(0 0 8px #ff7900)";
  let active = -1;
  return (elapsed, enabled = true) => {
    const state = constantMotion(elapsed, lengths),
      chain = chains[state.chain];
    if (active !== state.chain) {
      active = state.chain;
      route.setAttribute(
        "d",
        chain.map((p, i) => (i ? "L" : "M") + p.join(" ")).join(" "),
      );
    }
    const distance = state.progress * lengths[state.chain];
    const p = route.getPointAtLength(distance);
    packet.setAttribute("transform", `translate(${p.x} ${p.y})`);
    packet.style.display = enabled && state.moving ? "block" : "none";
    let d = "";
    if (enabled && state.moving)
      for (let i = 0; i <= 12; i++) {
        const q = route.getPointAtLength(
          Math.max(0, distance - 90) + (Math.min(distance, 90) * i) / 12,
        );
        d += (i ? " L" : "M") + q.x + " " + q.y;
      }
    for (const path of [edge, trail, core]) path.setAttribute("d", d);
    const pulsing = enabled && state.pulse !== null;
    pulse.style.display = pulsing ? "block" : "none";
    if (pulsing) {
      const end = chain[chain.length - 1];
      pulse.setAttribute("cx", end[0]);
      pulse.setAttribute("cy", end[1]);
      pulse.setAttribute("r", 16 + 24 * state.pulse);
      pulse.style.opacity = String(1 - state.pulse);
    }
  };
}
