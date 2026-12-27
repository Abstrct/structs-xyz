import type { Brush } from './station';

export function text(c: Brush, str: string | number, x: number, y: number, size = 18, color = '#f1f8ff', align: CanvasTextAlign = 'center', max = 480) {
  c.font = '900 ' + size + 'px ' + '"DC Display", "Arial Narrow", sans-serif';
  c.fillStyle = color; c.textAlign = align; c.textBaseline = 'middle';
  c.fillText(String(str), x, y, max);
}

export function panel(c: Brush, x: number, y: number, w: number, h: number, fill: string, stroke = '', radius = 5) {
  c.beginPath(); c.roundRect(x, y, w, h, radius);
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1.5; c.stroke(); }
}

export function line(c: Brush, x: number, y: number, x2: number, y2: number, color: string, width = 2) {
  c.beginPath(); c.moveTo(x, y); c.lineTo(x2, y2); c.lineWidth = width; c.strokeStyle = color; c.stroke();
}

export function poly(c: Brush, points: number[], fill: string, stroke = '', width = 1.5) {
  c.beginPath(); c.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  c.closePath();
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
}

export function dot(c: Brush, x: number, y: number, r: number, fill: string, stroke = '', width = 2) {
  c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2);
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
}

export function glow(c: Brush, x: number, y: number, r: number, color: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color); g.addColorStop(1, 'transparent');
  c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r);
}
