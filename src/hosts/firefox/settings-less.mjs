// What Vitre leaves out of Firefox's settings page: what does nothing here, is in Vitre's own
// settings, or is Mozilla's word where people take it for Vitre's (issue #243). The page asks this
// module as it is put together (engine/patches/0009-settings-less.patch), so what is left out is not
// there for its search either. The smoke test looks for every name in a Firefox without the patch,
// so a new Firefox that calls one otherwise is noticed.

export const LEFT_OUT = {
  // Updates and support, which Vitre has in its own settings under About, what Mozilla tries out, the
  // profiles, which are in the sidebar, and the page to make a home page of one's own. That one and the
  // two groups of the home page further down come with Firefox's new tab page, which Vitre has not.
  // Without them the settings would stop at an error on the way to their search, and it would find
  // nothing.
  pages: ['about', 'experimental', 'profiles', 'customHomepage'],
  // Firefox's tab bar and sidebar, its themes, its way to the profiles, data for Mozilla, which is all
  // off, and its tips.
  groups: ['homepage', 'home', 'profiles', 'browserLayout', 'browserTheme', 'dataCollection', 'recommendations'],
  // What its tab bar does, links to its home page and tab bar, and its mail service.
  settings: ['ctrlTabRecentlyUsedOrder', 'tabPreviewShowThumbnails', 'tabGroupSuggestions', 'tabGroupDragToCreate',
    'aiControlSmartTabGroupsSelect', 'related-settings-home-link', 'related-settings-tabs-browsing-link', 'relayIntegration'],
};

const PARTS = ['items', 'options'];                 // where Firefox keeps the settings inside of a setting

export const isPageLeftOut = id => LEFT_OUT.pages.includes(id);

// A page as Firefox describes it, with the names of its groups.
export const lessOfPage = config => ({ ...config, groupIds: config.groupIds.filter(id => !LEFT_OUT.groups.includes(id)) });

// A group of settings, or one setting that holds others, as Firefox describes it.
export function lessOfGroup(config) {
  const less = { ...config };
  for (const key of PARTS) if (config[key]) less[key] = config[key].filter(isKept).map(lessOfGroup);
  return less;
}

// A row that only holds what is left out goes with it, or an empty one would stay.
function isKept(part) {
  if (LEFT_OUT.settings.includes(part.id)) return false;
  return !PARTS.some(key => part[key]?.length && !part[key].some(isKept));
}
