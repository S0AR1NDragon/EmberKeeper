// Только официальные форматы YouTube; произвольные домены не превращаются в embed.
const YOUTUBE_HOSTS = new Set(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','youtube-nocookie.com','www.youtube-nocookie.com','youtu.be','www.youtu.be']);
export function youtubeVideoId(value) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  let u; try { u = new URL(value.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !YOUTUBE_HOSTS.has(u.hostname.toLowerCase())) return null;
  const host=u.hostname.toLowerCase(), path=u.pathname.split('/').filter(Boolean);
  let id;
  if (host.endsWith('youtu.be')) { if(path.length!==1)return null; id=path[0]; }
  else if (u.pathname==='/watch') id=u.searchParams.get('v');
  else if (['embed','shorts','live'].includes(path[0]) && path.length===2) id=path[1];
  return typeof id==='string' && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}
export function youtubeEmbedUrl(value) {
  const id=youtubeVideoId(value);
  return id ? `https://www.youtube-nocookie.com/embed/${id}` : null;
}
export function isYoutubeLink(value) {
  try { return YOUTUBE_HOSTS.has(new URL(String(value).trim()).hostname.toLowerCase()); } catch { return false; }
}
