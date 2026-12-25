// @vitest-environment happy-dom
// Eiweiß als Einträge: ändern, löschen, zurückholen - offline, langsamer Server, zwei Geräte, Mitternacht.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { proteinSum, validGrams, type ProteinEntry } from '@/lib/proteinEntries';
import { localDay } from '@/lib/wellness';
import { useAppStore } from '@/stores/app';
import { useAthleteStore } from '@/stores/athlete';
import DailyBodyCard from '@/components/athlete/DailyBodyCard.vue';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };
const entry = (clientId: string, grams: number, over: Partial<ProteinEntry> = {}): ProteinEntry => ({ clientId, day: localDay(), grams, food: null, time: '08:00', updatedAt: '1', ...over });

/** Server-Attrappe mit Zeilen je Client-Id; `rows` ist der Stand auf dem Server. */
function server(initial: ProteinEntry[] = []) {
  const rows = new Map(initial.map((e) => [e.clientId, e]));
  const state = { rows, offline: false, holdGet: null as Promise<void> | null };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (state.offline) throw new TypeError('Failed to fetch');
    const method = init?.method ?? 'GET';
    const id = url.match(/^\/api\/protein\/(.+)$/)?.[1];
    if (id && method === 'PUT') { rows.set(id, { ...JSON.parse(String(init!.body)), clientId: id, updatedAt: 'server' }); return json({}); }
    if (id && method === 'DELETE') { rows.delete(id); return new Response(null, { status: 204 }); }
    if (url === '/api/protein') { const answer = json([...rows.values()]); await state.holdGet; return answer; }
    return json(method === 'GET' ? [] : {});
  }));
  return state;
}
/** Ein Gerät = eigener Pinia-Zustand. */
function device() {
  setActivePinia(createPinia());
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' } as typeof app.user;
  app.online = true;
  return useAthleteStore();
}

beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Summe und Prüfung', () => {
  it('Einträge plus Tageswert der älteren App; Gelöschtes und andere Tage zählen nicht', () => {
    const list = [entry('a', 30), entry('b', 20, { pending: 'delete' }), entry('c', 50, { day: '2020-01-01' })];
    expect(proteinSum(list, 25, localDay())).toBe(55);
    expect(proteinSum(list, null, localDay())).toBe(30);
  });
  it('nur 1-600 g', () => {
    expect([validGrams(0), validGrams(-5), validGrams(601), validGrams(NaN), validGrams(null), validGrams(24.6)]).toEqual([null, null, null, null, null, 25]);
  });
});

describe('Synchronisierung', () => {
  it('ohne Netz: hinzufügen, ändern, löschen bleiben nach Neustart und gehen später raus', async () => {
    const s = server([entry('pe-old00001', 40)]);
    let d = device();
    await d.load();
    s.offline = true;
    const id = d.addProtein(30)!;
    d.updateProtein(id, 35);
    d.removeProtein('pe-old00001');
    await settle();
    d = device(); // App neu gestartet, immer noch offline
    await d.load();
    expect(d.proteinOn(localDay())).toBe(35);
    s.offline = false;
    await d.pushPending();
    expect([...s.rows.values()].map((e) => [e.clientId, e.grams])).toEqual([[id, 35]]);
  });

  it('zwei Geräte mit altem Stand: beide Mahlzeiten bleiben, Gelöschtes kommt nicht zurück', async () => {
    const s = server([entry('pe-old00001', 40)]);
    const a = device(); await a.load();
    const saved = localStorage.getItem('sprintlog:7:protein')!;
    const b = device(); await b.load();
    a.removeProtein('pe-old00001');
    a.addProtein(30);
    await settle();
    localStorage.setItem('sprintlog:7:protein', saved);
    b.addProtein(20);
    await settle();
    expect([...s.rows.values()].map((e) => e.grams).sort()).toEqual([20, 30]);
    await b.load();
    expect(b.proteinOn(localDay())).toBe(50);
  });

  it('langsamer Server: Eintrag während des Ladens verschwindet nicht', async () => {
    const s = server();
    const d = device();
    let release!: () => void;
    s.holdGet = new Promise((r) => { release = r; });
    const loading = d.load();
    await settle();
    d.addProtein(30);
    await settle();
    release();
    await loading;
    expect(d.proteinOn(localDay())).toBe(30);
  });

  it('Mitternacht: zählt für den Tag des Antippens, auch wenn die Anzeige noch den alten Tag hat', async () => {
    server();
    const d = device();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 12, 23, 59, 50));
    useAppStore().clock = Date.now();
    d.addProtein(10);
    vi.setSystemTime(new Date(2026, 10, 13, 0, 0, 10));
    d.addProtein(20);
    expect(d.proteinEntries.map((e) => [e.day, e.grams, e.time])).toEqual([['2026-11-12', 10, '23:59'], ['2026-11-13', 20, '00:00']]);
  });

  it('Löschen und Zurückholen: auch nach dem Senden genau ein Eintrag', async () => {
    const s = server();
    const d = device();
    const id = d.addProtein(30, undefined, 'quark')!;
    await settle();
    const before = d.proteinEntries[0]!;
    d.removeProtein(id);
    await settle();
    expect(s.rows.size).toBe(0);
    d.restoreProtein(before);
    await settle();
    expect([...s.rows.values()]).toMatchObject([{ clientId: id, grams: 30, food: 'quark' }]);
  });
});

describe('Liste in der Karte', () => {
  it('zeigt Einträge und den älteren Tageswert; ändern und löschen wirken auf die Summe', async () => {
    server();
    const d = device();
    d.daily = [{ day: localDay(), proteinG: 25 }];
    d.addProtein(30, undefined, 'quark');
    const w = mount(DailyBodyCard);
    const total = () => w.get('[data-test=protein-today]').text();
    expect(w.findAll('[data-test=protein-entry]')).toHaveLength(2);
    expect(total()).toBe('55');
    await w.findAll('[data-test=protein-entry]')[0]!.get('button').trigger('click');
    await w.get('[data-test=protein-entry-grams]').setValue('45');
    await w.get('[data-test=protein-entry] form').trigger('submit');
    expect(total()).toBe('70');
    await w.findAll('[data-test=protein-entry]')[1]!.get('button').trigger('click');
    await w.get('[data-test=protein-entry-delete]').trigger('click');
    expect(total()).toBe('45');
    expect(d.daily[0]!.proteinG).toBeNull();
    w.unmount();
  });
});
