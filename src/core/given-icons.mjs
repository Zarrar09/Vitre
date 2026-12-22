// The icon someone gave to a site (issue #59), in place of the site's own: an emoji, one or two
// initials, a small photo or a drawing from an SVG file.

import { pictureKind } from './profile-picture.mjs';
import { cleanDrawing } from './svg-icon.mjs';
import { siteOf } from './address.mjs';

const PHOTO = /^data:image\/webp;base64,[\w+/]+={0,2}$/;
const LARGEST_PHOTO = 60_000;

// 'emoji', 'initials', 'photo', 'drawing' or 'none'.
export function givenKind(value) {
  if (value && typeof value === 'object') return cleanDrawing(value) ? 'drawing' : 'none';
  if (typeof value !== 'string') return 'none';
  if (PHOTO.test(value)) return value.length <= LARGEST_PHOTO ? 'photo' : 'none';
  const kind = pictureKind(value);
  return kind === 'photo' ? 'none' : kind;   // that one is a file of the profile picture's
}

// The site whose icon a page has, or nothing for a page that is not on the web.
export function iconSiteOf(url) { return /^https?:/i.test(url ?? '') ? siteOf(url) : ''; }

// The icons as they were kept, without what will not do.
export function cleanGiven(sites) {
  return new Map(Object.entries(sites ?? {}).filter(([site, value]) => site && givenKind(value) !== 'none'));
}
