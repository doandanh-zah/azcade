import { useLayoutEffect, useRef } from "react";
export function useJourney() {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const steps = Array.from(
      root.current?.querySelectorAll<HTMLElement>("[data-journey-step]") || [],
    );
    let frame = 0;
    function measure() {
      frame = 0;
      const height = window.innerHeight;
      const centers = steps.map((el) => {
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      });
      const distances = centers.map((y) => Math.abs(y - height * 0.46));
      const active = distances.indexOf(Math.min(...distances));
      steps.forEach((el, i) => {
        const y = centers[i],
          visible = y < height * 0.94 && y > -height * 0.12;
        el.dataset.phase = !visible
          ? "outside"
          : i === active
            ? "active"
            : "near";
      });
    }
    const request = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request);
    return () => {
      window.removeEventListener("scroll", request);
      window.removeEventListener("resize", request);
      cancelAnimationFrame(frame);
    };
  }, []);
  return root;
}
