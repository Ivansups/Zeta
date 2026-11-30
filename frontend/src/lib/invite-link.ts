/**
 * Turn the backend-relative invite path into a shareable absolute URL.
 *
 * The API returns `/invite/<token>`; pasting that into a chat yields a dead
 * path, so every link shown to or copied by a user must carry the origin.
 */
export function toAbsoluteInviteUrl(link: string, origin: string): string {
  return new URL(link, origin).toString();
}
