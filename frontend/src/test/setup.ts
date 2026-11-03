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

// A form with files reaches a route action as a Request with a multipart body, and the
// action reads it back with request.formData(). In the tests that round trip breaks for
// files: jsdom's File objects and Node's multipart reader don't fit together. So here a
// Request made from a FormData simply hands back that same FormData. A real browser does
// the round trip itself.
class TestRequest extends Request {
  readonly #sentFormData: FormData | null;

  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(input, init);
    this.#sentFormData = init?.body instanceof FormData ? init.body : null;
  }

  override formData(): Promise<FormData> {
    return this.#sentFormData ? Promise.resolve(this.#sentFormData) : super.formData();
  }
}
globalThis.Request = TestRequest;
