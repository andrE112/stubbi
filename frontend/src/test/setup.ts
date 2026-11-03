// Runs once before each test file (see `setupFiles` in vitest.config.ts).

// jsdom, the pretend browser the tests run in, knows the <dialog> element but not its
// showModal() and close() methods. These stand-ins do what matters for the tests: an
// open dialog has the `open` attribute, and closing it sends a "close" event. A real
// browser sends that event a moment later, as its own task, which setTimeout copies.
HTMLDialogElement.prototype.showModal = function showModal() {
  this.setAttribute('open', '');
};

HTMLDialogElement.prototype.close = function close() {
  if (!this.hasAttribute('open')) return;
  this.removeAttribute('open');
  setTimeout(() => this.dispatchEvent(new Event('close')), 0);
};
