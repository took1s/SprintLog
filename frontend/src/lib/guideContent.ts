// Eigenes Modul, weil Anleitungen und Figuren groß sind: wird erst geladen, wenn eine Karte aufgehen soll.
import type { Exercise } from '../types';
import { howtoFor } from '../i18n/howto';
import { techniqueFor } from './figure';

export const hasGuide = (ex: Exercise): boolean => !!howtoFor(ex) || !!techniqueFor(ex).technique;
