/**
 * Turn the backend-relative invite path into a shareable absolute URL.
 *
 * The API returns `/invite/<token>`; pasting that into a chat yields a dead
 * path, so every link shown to or copied by a user must carry the origin.
 */
export function toAbsoluteInviteUrl(link: string, origin: string): string {
  try {
    return new URL(link, origin).toString();
  } catch {
    return link;
  }
}

/**
 * Turn a web invite link into a Telegram bot deep link.
 *
 * The bot deep link is the primary way to share an invite: it opens the bot,
 * which offers a Mini App button and keeps Telegram as the identity provider.
 */
export function toBotInviteUrl(
  webInviteUrl: string,
  botUsername: string,
): string | null {
  const username = botUsername.trim().replace(/^@/, "");
  const token = inviteTokenFromUrl(webInviteUrl);
  if (!username || !token) {
    return null;
  }
  return `https://t.me/${username}?start=invite_${encodeURIComponent(token)}`;
}

/**
 * Deep link that opens the Mini App directly, skipping the bot message.
 * Works only when the Mini App has a short name registered in BotFather.
 */
export function toMiniAppInviteUrl(
  webInviteUrl: string,
  botUsername: string,
  miniAppName: string,
): string | null {
  const username = botUsername.trim().replace(/^@/, "");
  const appName = miniAppName.trim().replace(/^@/, "");
  const token = inviteTokenFromUrl(webInviteUrl);
  if (!username || !appName || !token) {
    return null;
  }
  return `https://t.me/${username}/${appName}?startapp=invite_${encodeURIComponent(token)}`;
}

export function inviteTokenFromUrl(webInviteUrl: string): string | null {
  if (!webInviteUrl || typeof webInviteUrl !== "string") {
    return null;
  }
  let url: URL;
  try {
    url = new URL(webInviteUrl, "https://zeta.local");
  } catch {
    return null;
  }
  const match = url.pathname.match(/\/invite\/([^/?#]+)/);
  if (!match || !match[1]) {
    return null;
  }
  try {
    return decodeURIComponent(match[1]).trim() || null;
  } catch {
    return match[1].trim() || null;
  }
}
