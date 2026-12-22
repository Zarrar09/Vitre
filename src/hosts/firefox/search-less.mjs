// What Vitre leaves out of a search with the engines Firefox brings along: the codes that say who
// sent it (issue #248). They belong to Mozilla's agreements with the engines, which Vitre has no
// part in, and tell of the user only which program they use. The engine asks this module as it
// builds the address of a search or a suggestion (engine/patches/0010-search-less.patch). What a
// user adds as an engine never comes by here.

// Names that only ever carry a code: of a program, a campaign or an experiment.
const CODES = new Set(['campid', 'channel', 'cmpid', 'FF-SearchBox', 'form', 'mkcid', 'mkevt', 'mkrid', 'mozhint', 'nil_ch',
  'origin', 'sourceid', 'toolid', 'utm_medium', 'utm_source']);
// With these an engine knows what to answer with, so client=firefox asks for the usual list.
const ANSWERS = new Set(['client', 'fmt', 'type']);
const FROM_FIREFOX = /^(ff|firefox|moz)/i;

// Firefox puts the code of the country or the company in the place of the first, and asks an
// experiment or a company's policy for the others.
const isCode = ({ name, value, experimentConfig, enterpriseValue }) => value === '{partnerCode}'
  || !!experimentConfig || !!enterpriseValue
  || CODES.has(name) || (!ANSWERS.has(name) && FROM_FIREFOX.test(value ?? ''));

// One address of an engine as Firefox describes it: { base, params: [{ name, value }], … }.
export const lessOfSearch = url => (url.params ? { ...url, params: url.params.filter(param => !isCode(param)) } : url);
