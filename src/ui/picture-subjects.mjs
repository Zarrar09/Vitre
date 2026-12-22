// What the picture picker can choose a picture for: the profile button, and a site (issue #59).
// Each says how its picture is read, kept and taken away, so the picker is the same for both.
//
//   { title, value, set(value), none: { icon, label }, file: { label, pick(): Promise<value | null> } | null }

import { readSvg } from '../core/svg-icon.mjs';

const PROFILE = 'profile.picture';

export function profilePicture({ settings, files }) {
  return {
    title: 'Your picture',
    get value() { return settings.get(PROFILE); },
    set: value => settings.set(PROFILE, value),
    none: { icon: 'profile', label: 'None' },
    file: files?.pickPicture ? { label: 'Photo', pick: () => files.pickPicture() } : null,
  };
}

export function sitePicture({ icons, files, site }) {
  return {
    title: `Icon for ${site}`,
    get value() { return icons.ofSite(site); },
    set: value => icons.giveSite(site, value),
    none: { icon: 'globe', label: 'The site\u2019s own' },
    file: files?.pickSiteIcon ? { label: 'Photo or SVG', pick: async () => {
      const picked = await files.pickSiteIcon();
      return picked?.svg ? readSvg(picked.svg) : picked?.photo ?? null;
    } } : null,
  };
}
