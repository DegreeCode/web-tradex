/** A dispatch keeps the listeners it started with, even if a callback subscribes or unsubscribes. */
export class SocketListeners<T> {
  private handlers: readonly T[] = [];

  get snapshot(): readonly T[] {
    return this.handlers;
  }

  subscribe(handler: T): () => void {
    if (!this.handlers.includes(handler)) this.handlers = [...this.handlers, handler];
    return () => {
      if (this.handlers.includes(handler)) this.handlers = this.handlers.filter(item => item !== handler);
    };
  }
}
