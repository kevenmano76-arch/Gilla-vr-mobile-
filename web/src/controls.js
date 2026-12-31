export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function clampVector(x, y, maxLength = 1) {
  const length = Math.hypot(x, y);
  if (length <= maxLength || length === 0) return { x, y };
  return { x: (x / length) * maxLength, y: (y / length) * maxLength };
}

export class Joystick {
  constructor(element, onChange, { enabled = true } = {}) {
    this.element = element;
    this.knob = element.querySelector('.joystick-knob');
    this.onChange = onChange;
    this.enabled = enabled;
    this.pointerId = null;
    this.value = { x: 0, y: 0 };
    this.handleDown = this.handleDown.bind(this);
    this.handleMove = this.handleMove.bind(this);
    this.handleUp = this.handleUp.bind(this);
    element.addEventListener('pointerdown', this.handleDown);
    element.addEventListener('pointermove', this.handleMove);
    element.addEventListener('pointerup', this.handleUp);
    element.addEventListener('pointercancel', this.handleUp);
    element.addEventListener('lostpointercapture', this.handleUp);
  }

  handleDown(event) {
    if (!this.enabled || this.pointerId !== null || event.button > 0) return;
    event.preventDefault();
    event.stopPropagation();
    this.pointerId = event.pointerId;
    this.element.setPointerCapture?.(event.pointerId);
    this.update(event.clientX, event.clientY);
  }

  handleMove(event) {
    if (event.pointerId !== this.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    this.update(event.clientX, event.clientY);
  }

  handleUp(event) {
    if (event.pointerId !== this.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    this.pointerId = null;
    this.setValue({ x: 0, y: 0 });
  }

  update(clientX, clientY) {
    const rect = this.element.getBoundingClientRect();
    const radius = Math.max(20, rect.width * 0.38);
    const value = clampVector(
      (clientX - (rect.left + rect.width / 2)) / radius,
      (clientY - (rect.top + rect.height / 2)) / radius,
    );
    this.setValue(value);
  }

  setValue(value) {
    this.value = clampVector(Number(value.x) || 0, Number(value.y) || 0);
    const travel = this.element.clientWidth * 0.22;
    if (this.knob) {
      this.knob.style.transform = `translate(${this.value.x * travel}px, ${this.value.y * travel}px)`;
    }
    this.onChange?.({ ...this.value });
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) this.reset();
  }

  reset() {
    this.pointerId = null;
    this.setValue({ x: 0, y: 0 });
  }

  destroy() {
    this.element.removeEventListener('pointerdown', this.handleDown);
    this.element.removeEventListener('pointermove', this.handleMove);
    this.element.removeEventListener('pointerup', this.handleUp);
    this.element.removeEventListener('pointercancel', this.handleUp);
    this.element.removeEventListener('lostpointercapture', this.handleUp);
  }
}

export function nextNavigationElement(elements, current, direction) {
  const visible = elements.filter((element) => !element.disabled && element.offsetParent !== null);
  if (!visible.length) return null;
  const index = visible.indexOf(current);
  if (index < 0) return visible[0];
  return visible[(index + direction + visible.length) % visible.length];
}
