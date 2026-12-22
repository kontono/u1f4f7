/**
 * A problem with the photo itself, so trying again can't help. The message is
 * shown to the admin. Any other error is retried by the queue.
 */
export class PhotoError extends Error {
  override name = "PhotoError";
}
