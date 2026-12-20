// The interface languages, in the order the language menu shows them. English is the language
// the app is written in, so its list is empty. To add a language: copy nl.ts to a file named after
// the language code, translate the right-hand sides, and add it here. Open the app with #i18n at the
// end of the address and run railplanMissing() in the browser console to see text still missing.
import { type Language } from '../i18n.ts';
import { nl } from './nl.ts';

export const en: Language = { code: 'en', name: 'English', strings: {} };
export const LANGUAGES: Language[] = [en, nl];
