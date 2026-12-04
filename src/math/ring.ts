/* Plain module so the course page's islands can use it (course.ts reads astro:content, which the browser cannot). */
/** Ring geometry: the arc length for a percent, so pages and tests share one formula. */
export function ringArc(percent: number, size: number, stroke: number) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  return { radius, circumference, dash: (circumference * percent) / 100 };
}
