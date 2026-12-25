// @vitest-environment happy-dom
// Start für Neulinge: Fragen je Sportart, passende Pläne, Abgleich der Sportart (offline, langsamer Server, zwei Geräte).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import { useAppStore } from '../src/stores/app';
import { markNewcomer, useOnboardingStore } from '../src/stores/onboarding';
import { useAthleteStore } from '../src/stores/athlete';
import { answersFor, firstAnswers, stepsFor } from '../src/lib/onboarding';
import { recommendPlans } from '../src/lib/planBuilder';
import TodayHero from '../src/components/workout/TodayHero.vue';
import TodayTodo from '../src/components/workout/TodayTodo.vue';
import OnboardingSheet from '../src/components/OnboardingSheet.vue';
import type { ProgramTemplate, Workout } from '../src/types';

// Lesen statt importieren: im Docker-Image baut das Frontend ohne den Server-Ordner, ein Import bräche dort die Typprüfung
const TEMPLATES = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../SprintLog.Api/Data/program-templates.json'), 'utf8')) as ProgramTemplate[];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Call = { method: string; url: string; body: unknown };
let calls: Call[];
let respond: (c: Call) => Response | Promise<Response>;

function signedIn() {
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' };
  return { app, onboarding: useOnboardingStore() };
}
const stored = () => JSON.parse(localStorage.getItem('sprintlog:7:sport') ?? 'null') as { value: string; pending: boolean } | null;

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.restoreAllMocks();
  calls = [];
  respond = () => json({ sport: null });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const c = { method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) as unknown : null };
    calls.push(c);
    return respond(c);
  }));
});

describe('questions', () => {
  test('only footballers are asked for the match day', () => {
    expect(stepsFor('football')).toContain('match');
    expect(stepsFor('gym')).not.toContain('match');
    expect(stepsFor('home')).not.toContain('match');
  });

  test('switching the sport drops football goals and the match day', () => {
    const a = answersFor('gym', { ...firstAnswers(), focus: 'speed', matchDay: 6 });
    expect([a.focus, a.matchDay]).toEqual(['fitness', null]);
    expect(answersFor('football', { ...firstAnswers(), focus: 'speed', matchDay: 6 })).toMatchObject({ focus: 'speed', matchDay: 6 });
  });

  test('plans fit the sport: no football plans in the gym, no barbell at home, something for every beginner', () => {
    for (const daysPerWeek of [2, 3, 4, 5]) {
      const gym = recommendPlans(TEMPLATES, { ...answersFor('gym', firstAnswers()), daysPerWeek });
      expect(gym.length).toBeGreaterThan(0);
      expect(gym.every((c) => c.template.category !== 'Football')).toBe(true);
      expect(recommendPlans(TEMPLATES, { ...answersFor('home', firstAnswers()), daysPerWeek }).map((c) => c.template.key)).toEqual(['bodyweight-rr']);
      expect(recommendPlans(TEMPLATES, { ...answersFor('football', firstAnswers()), daysPerWeek }).length).toBeGreaterThan(0);
    }
  });
});

describe('onboarding', () => {
  test('is shown once after registration, survives a restart and never comes back when skipped', () => {
    markNewcomer(7);
    const { onboarding } = signedIn();
    onboarding.hydrate();
    expect(onboarding.open).toBe(true);
    onboarding.hydrate(); // App neu gestartet, noch nichts beantwortet
    expect(onboarding.open).toBe(true);
    onboarding.finish();
    onboarding.hydrate();
    expect(onboarding.open).toBe(false);
  });

  test('existing accounts are not asked and count as football', () => {
    const { onboarding } = signedIn();
    onboarding.hydrate();
    expect([onboarding.open, onboarding.sport, onboarding.football]).toEqual([false, null, true]);
  });

  test('waits until the recovery codes are saved, then one tap leads to the next question', async () => {
    markNewcomer(7);
    const { app, onboarding } = signedIn();
    app.recoveryCodes = ['A'];
    onboarding.hydrate();
    const w = mount(OnboardingSheet, { global: { stubs: { transition: false } } });
    expect(w.find('[data-test=onboarding]').exists()).toBe(false);
    app.recoveryCodes = null;
    await nextTick();
    await w.find('[data-sport=gym]').trigger('click');
    expect(w.find('[data-test=onboarding]').attributes('data-step')).toBe('focus');
    expect(w.find('[data-focus=football]').exists()).toBe(false);
    await w.find('[data-focus=muscle]').trigger('click');
    await w.find('[data-days="3"]').trigger('click');
    expect(w.find('[data-test=onboarding]').attributes('data-step')).toBe('level');
    await w.find('[data-test=onboarding-back]').trigger('click');
    expect(w.find('[data-days="3"]').attributes('aria-pressed')).toBe('true');
    await w.find('[data-test=onboarding-skip]').trigger('click');
    expect(onboarding.open).toBe(false);
  });
});

describe('sport sync', () => {
  test('offline: applies at once and is sent later', async () => {
    const { app, onboarding } = signedIn();
    app.online = false;
    onboarding.setSport('gym');
    await flushPromises();
    expect([onboarding.football, stored()]).toEqual([false, { value: 'gym', pending: true }]);
    expect(calls).toHaveLength(0);
    app.online = true;
    respond = (c) => json(c.body);
    await onboarding.pushPending();
    expect(calls).toMatchObject([{ method: 'PUT', url: '/api/profile/athlete/sport', body: { sport: 'gym' } }]);
    expect(stored()).toEqual({ value: 'gym', pending: false });
  });

  test('server trouble keeps the choice pending', async () => {
    const { onboarding } = signedIn();
    respond = () => json({}, 503);
    onboarding.setSport('home');
    await flushPromises();
    expect(stored()).toEqual({ value: 'home', pending: true });
  });

  test('slow server: an old answer does not overwrite a newer choice', async () => {
    const { onboarding } = signedIn();
    let release!: (r: Response) => void;
    respond = (c) => (c.method === 'GET' ? new Promise<Response>((r) => { release = r; }) : json(c.body));
    const loading = onboarding.load();
    await flushPromises();
    onboarding.setSport('gym');
    release(json({ sport: 'football' }));
    await loading;
    await flushPromises();
    expect(onboarding.sport).toBe('gym');
  });

  test('changed twice while the first request is on its way: the last choice is sent', async () => {
    const { onboarding } = signedIn();
    const release: ((r: Response) => void)[] = [];
    respond = () => new Promise<Response>((r) => { release.push(r); });
    onboarding.setSport('gym');
    await flushPromises();
    onboarding.setSport('home');
    await flushPromises();
    release.forEach((r) => r(json({})));
    await flushPromises();
    expect(calls.at(-1)!.body).toEqual({ sport: 'home' });
    expect(stored()?.value).toBe('home');
  });

  test('second device takes over the choice from the account', async () => {
    const { onboarding } = signedIn();
    onboarding.hydrate();
    respond = () => json({ sport: 'gym' });
    await onboarding.load();
    expect(onboarding.football).toBe(false);
  });
});

describe('first home screen', () => {
  const workout = (id: number) => ({ id, date: new Date(Date.now() - 86_400_000 * id).toISOString(), workoutType: 'Gym', sets: [] }) as unknown as Workout;

  test('BUG: without a plan the coach said "just follow the plan"', () => {
    const { app } = signedIn();
    app.history = [workout(2)];
    app.historyKnown = true;
    const text = mount(TodayHero).find('[data-test=coach-text]').text();
    expect(text).not.toMatch(/stick to the plan|follow (the|your) plan/i);
    expect(text).toContain('no plan yet');
  });

  test('newcomer: one main button, plan as the second way', () => {
    const { app } = signedIn();
    app.historyKnown = true;
    const w = mount(TodayHero);
    expect(w.findAll('.today-cta')).toHaveLength(1);
    expect(w.find('[data-test=start-empty]').text()).toContain('Start first workout');
    expect(w.find('[data-test=coach-build]').text()).toBe('Choose a plan');
  });

  test('history not loaded yet: nobody is called a newcomer', () => {
    const { app } = signedIn();
    expect(app.newcomer).toBe(false);
  });

  test('protein and tests appear when needed', async () => {
    const { app } = signedIn();
    app.settings.showProtein = false;
    const w = mount(TodayTodo);
    expect(w.find('[data-test=today-todo]').exists()).toBe(false);
    app.history = [workout(1), workout(2), workout(3)];
    await nextTick();
    expect(w.find('[data-test=todo-tests]').exists()).toBe(true);
    expect(w.find('[data-test=todo-protein]').exists()).toBe(false);
    // Wer Protein einträgt, sieht die Zeile auch mit ausgeschaltetem Schalter
    await useAthleteStore().addProtein(30);
    await nextTick();
    expect(w.find('[data-test=todo-protein]').exists()).toBe(true);
  });
});
