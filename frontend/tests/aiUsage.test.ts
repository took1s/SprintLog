// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import AiUsagePanel from '../src/components/AiUsagePanel.vue';
import { setLocale } from '../src/i18n';
import { nextQuotaReset } from '../src/lib/aiUsage';
import { useAiStore } from '../src/stores/ai';
import { CONSENT_VERSION } from '../src/legal/version';
import { useAppStore } from '../src/stores/app';
import { useConsentStore } from '../src/stores/consent';

const status = { enabled: true, remaining: 9, dailyLimit: 12, costs: { quick: 1, deep: 4, plan: 6, analysis: 6 } };

function setup(post: () => Promise<unknown>) {
  const app = useAppStore();
  app.user = { userId: 7, username: 'tester' };
  vi.spyOn(app, 'api').mockReturnValue({ get: async () => status, post: vi.fn(post) } as unknown as ReturnType<typeof app.api>);
  useConsentStore().state.ai = { version: CONSENT_VERSION, grantedAt: '2026-12-25T08:00:00Z' }; // ohne Einwilligung würde erst gefragt
  const ai = useAiStore();
  ai.status = { ...status };
  return ai;
}

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('thorough mode only for plans and reviews', () => {
  const ok = async () => ({ answer: 'ok', remaining: 5 });

  test('starts quick, even if this device used to remember "thorough"', () => {
    localStorage.setItem('sprintlog:aiMode', 'deep');
    expect(setup(ok).mode).toBe('quick');
  });

  test('applies to one question, then returns to quick', async () => {
    const ai = setup(ok);
    ai.mode = 'deep';
    await ai.ask('Review my month');
    expect(ai.messages.map((m) => m.mode)).toEqual(['deep', 'deep']);
    expect(ai.mode).toBe('quick');
  });

  test('a failed thorough question is retried thorough, the next one is quick', async () => {
    let fail = true;
    const ai = setup(async () => { if (fail) throw new Error('boom'); return ok(); });
    ai.mode = 'deep';
    await ai.ask('Review my month');
    expect(ai.mode).toBe('quick');
    fail = false;
    await ai.retry();
    expect(ai.messages.map((m) => m.mode)).toEqual(['deep', 'deep']);
    expect(ai.mode).toBe('quick');
  });

  test('an unsent thorough choice is gone when the chat is opened again', () => {
    const ai = setup(ok);
    ai.mode = 'deep';
    ai.openChat();
    expect(ai.mode).toBe('quick');
  });
});

describe('usage', () => {
  test('resets at the next UTC midnight', () => {
    expect(nextQuotaReset(new Date('2026-12-31T23:59:59Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(nextQuotaReset(new Date('2026-12-25T00:00:00Z')).toISOString()).toBe('2026-12-26T00:00:00.000Z');
  });

  test('panel says what is used and what each kind costs', async () => {
    setup(async () => ({}));
    await setLocale('en');
    const text = mount(AiUsagePanel).text();
    expect(text).toContain('Used today: 3 of 12 points');
    expect(text).toContain('4 points');
    expect(text).toContain('1 point');
  });
});
