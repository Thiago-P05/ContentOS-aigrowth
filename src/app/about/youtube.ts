const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

/** Only an exact 11 character video ID is accepted: no URLs, spaces or query strings. */
export function parseYouTubeId(value: string | undefined): string | null {
  return value && YOUTUBE_ID.test(value) ? value : null;
}
