// @vitest-environment happy-dom
// Einstellungen: sechs Abschnitte, keine Einstellung verloren, Pause nie leer, Zurück geht erst zur Übersicht.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import SettingsModal from '../src/components/SettingsModal.vue';
import { handleBack } from '../src/lib/androidBack';
import { recoveryState } from '../src/lib/accountRecovery';
import { restSeconds } from '../src/lib/restSeconds';
import { setTheme } from '../src/lib/theme';
import { useAiStore } from '../src/stores/ai';
import { DEFAULT_SETTINGS, useAppStore, type SettingsPage } from '../src/stores/app';
import { useGuideStore } from '../src/stores/guide';
import { useRemindersStore } from '../src/stores/reminders';
import type { Exercise, Profile } from '../src/types';

const KEY = 'sprintlog:settings';
const bench: Exercise = { id: 1, name: 'Bench Press', category: 'Gym', muscleGroup: 'Chest', trackingType: 'WeightReps' };
const profile = (over: Partial<Profile> = {}): Profile => ({ id: 7, username: 'tester', createdAt: '2026-10-01T00:00:00Z', workoutCount: 3, customExerciseCount: 0, email: null, emailVerified: false, recoveryCodesRemaining: 8, ...over });

function setup() {
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' };
  const ai = useAiStore();
  ai.status = { enabled: true } as typeof ai.status;
  app.openSettings();
  const w = mount(SettingsModal, { attachTo: document.body, global: { stubs: { transition: true } } });
  const open = async (p: SettingsPage) => { app.settingsPage = p; await nextTick(); await nextTick(); };
  return { app, w, open };
}

enableAutoUnmount(afterEach);
beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  document.body.innerHTML = '';
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
  setTheme('sky');
});

describe('sections', () => {
  test('the overview has six rows and says what is set right now', async () => {
    const { app, w } = setup();
    expect(w.findAll('[data-settings-page]').map((x) => x.attributes('data-settings-page'))).toEqual(['profile', 'training', 'look', 'reminders', 'data', 'account']);
    app.settings.restGym = 75;
    app.profile = profile({ recoveryCodesRemaining: 0 });
    await nextTick();
    expect(w.get('[data-settings-page=training]').text()).toContain('gym 75 s');
    expect(w.get('[data-settings-page=look]').text()).toContain('Auto');
    expect(w.get('[data-settings-page=account]').text()).toContain('No password reset');
  });

  test('every setting of the old list is still there', async () => {
    const { app, w, open } = setup();
    useRemindersStore().prefs.enabled = true;
    app.settings.expertTerms = true;
    expect(w.find('[data-test=settings-tour]').exists()).toBe(true);
    const expected: Record<SettingsPage, string[]> = {
      profile: ['[data-sport-option=football]', '[data-sport-option=gym]', '[data-sport-option=home]', '[data-test=settings-profile]', 'button[lang=ru]', 'button[lang=de]', 'button[lang=en]'],
      training: ['[data-test=rest-gym]', '[data-test=rest-field]', '[data-test=settings-guide]'],
      look: ['[data-sky-option=auto]', '[data-sky-option=day]', '[data-sky-option=night]', '[data-sky-option=red]', '[data-test=picture-note]', '[data-test=other-themes]', '[data-icon-option=auto]', '[data-icon-option=default]', '[data-icon-option=halloween]'],
      reminders: ['[data-test=reminders-enable]', '[data-reminder=routines]', '[data-reminder=checkIn]', '[data-reminder=today]', '[data-reminder=report]', '[data-test=reminders-count]'],
      data: ['[data-test=settings-sync]', '[data-test=export-csv]', '[data-test=export-json]'],
      account: ['[data-test=security]', '[data-test=logout]', '[data-test=delete-account]'],
    };
    const switches: string[] = [];
    for (const [page, selectors] of Object.entries(expected) as [SettingsPage, string[]][]) {
      await open(page);
      for (const s of selectors) expect(w.find(s).exists(), `${page} ${s}`).toBe(true);
      switches.push(...w.findAll('[data-setting]').map((x) => x.attributes('data-setting')!));
    }
    // Jeder Schalter genau einmal, auch einer, der später dazukommt
    const flags = Object.entries(DEFAULT_SETTINGS).filter(([, v]) => typeof v === 'boolean').map(([k]) => k);
    expect(switches.sort()).toEqual(flags.sort());
  });

  test('switches write the same settings as before', async () => {
    const { app, w, open } = setup();
    await open('training');
    await w.get('[data-setting=sound] input').setValue(false);
    expect(app.settings.sound).toBe(false);
    expect(w.find('[data-setting=countdown]').exists()).toBe(false);
    expect(app.settings.countdown, 'hidden, but kept').toBe(DEFAULT_SETTINGS.countdown);
    const guide = useGuideStore();
    const before = guide.on;
    await w.get('[data-test=settings-guide]').setValue(!before);
    expect(guide.on).toBe(!before);
  });

  test('light and dark are only offered for the other themes', async () => {
    const { w, open } = setup();
    await open('look');
    await w.get('[data-test=other-themes]').trigger('click');
    expect(w.find('[aria-label="Mode"]').exists()).toBe(false);
    await w.get('[data-theme-option=mono]').trigger('click');
    expect(w.findAll('.set-seg [role=radio]')).toHaveLength(3);
  });
});

test('report a problem: a ready e-mail with the version, but nothing about the person', () => {
  const { w } = setup();
  const href = w.get('[data-test=settings-report]').attributes('href')!;
  expect(href).toMatch(/^mailto:sprintlog\.client@gmail\.com\?subject=/);
  const text = decodeURIComponent(href);
  expect(text).toContain('What happened?\r\n');
  expect(text).toContain('SprintLog v4');
  expect(text).toContain(navigator.userAgent);
  expect(text, 'no user name').not.toContain('tester');
  expect(href, 'mail programs show a plus sign as it is').not.toContain('+');
});

describe('way back', () => {
  test('Escape and Android back: first the overview, then out, focus returns to the row', async () => {
    const { app, w } = setup();
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') app.closeTopLayer(); }, { once: false });
    await w.get('[data-settings-page=look]').trigger('click');
    await flushPromises();
    expect(document.activeElement?.hasAttribute('data-back')).toBe(true);
    expect(handleBack()).toBe(true);
    await flushPromises();
    expect(app.settingsOpen).toBe(true);
    expect(document.activeElement?.getAttribute('data-settings-page')).toBe('look');
    handleBack();
    expect(app.settingsOpen).toBe(false);
  });

  test('swiping right goes back although the page lies in a dialog', async () => {
    const { app, w, open } = setup();
    await open('data');
    const fire = (type: string, x: number) => w.get('[data-page=data]').element.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'touch', clientX: x, clientY: 300 }));
    fire('pointerdown', 80); fire('pointerup', 300);
    expect(app.settingsPage).toBeNull();
    expect(app.settingsOpen).toBe(true);
  });

  test('opening again starts at the overview', async () => {
    const { app, open } = setup();
    await open('data');
    app.settingsOpen = false;
    app.openSettings();
    expect(app.settingsPage).toBeNull();
  });
});

describe('rest seconds', () => {
  test('only whole seconds within the limits, otherwise the fallback', () => {
    expect(['', ' ', 'abc', null, undefined, 0, -5, NaN].map((v) => restSeconds(v, 90))).toEqual(Array(8).fill(90));
    expect([3, '75', 62.4, 5000].map((v) => restSeconds(v, 90))).toEqual([10, 75, 62, 900]);
  });

  test('an emptied field keeps the last value, a typed one counts even without leaving the field', async () => {
    const { app, w, open } = setup();
    await open('training');
    const input = w.get<HTMLInputElement>('[data-test=rest-gym] input');
    await input.setValue('');
    await input.trigger('blur');
    expect(app.settings.restGym).toBe(90);
    expect(input.element.value).toBe('90');
    await w.findAll('[data-test=rest-gym] button')[1]!.trigger('click');
    expect(app.settings.restGym).toBe(105);
    input.element.value = '60';
    await input.trigger('input');
    app.settingsPage = null;
    await flushPromises();
    expect(app.settings.restGym).toBe(60);
  });

  test('an empty value saved by an older version no longer ends the rest at once', async () => {
    localStorage.setItem(KEY, JSON.stringify({ restGym: '', restField: 45, sound: false }));
    const app = useAppStore();
    await app.init();
    expect(app.settings).toMatchObject({ restGym: 90, restField: 45, sound: false });
    app.user = { userId: 7, username: 'tester' };
    app.exercises = [bench];
    app.openSetModal(bench);
    app.setModal.weight = 80;
    app.setModal.reps = 5;
    app.saveSet();
    expect(app.timer.duration).toBe(90);
  });
});

test('ways back into the account', () => {
  expect(recoveryState(null)).toBeNull();
  expect(recoveryState(profile({ email: 'a@b.c', emailVerified: true, recoveryCodesRemaining: 0 }))).toBe('verified');
  expect(recoveryState(profile({ email: 'a@b.c' }))).toBe('unverified');
  expect(recoveryState(profile({ email: 'a@b.c', recoveryCodesRemaining: 0 })), 'an unconfirmed address does not help').toBe('none');
  expect(recoveryState(profile())).toBe('codes');
});
