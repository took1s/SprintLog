<script setup lang="ts">
// Pausenlänge: antippen in 15er-Schritten oder die Zahl eintippen. Gespeichert wird nur ein gültiger Wert -
// ein leeres Feld zeigt beim Verlassen wieder den alten.
import { onBeforeUnmount, ref, watch } from 'vue';
import { t } from '@/i18n';
import { REST_MAX, REST_MIN, REST_STEP, restSeconds } from '@/lib/restSeconds';

const props = defineProps<{ label: string }>();
const seconds = defineModel<number>({ required: true });
const text = ref(String(seconds.value));
watch(seconds, (v) => { text.value = String(v); });

function commit() {
  seconds.value = restSeconds(text.value, seconds.value);
  text.value = String(seconds.value);
}
// Zurück-Taste mitten im Tippen: das Getippte gilt trotzdem
onBeforeUnmount(commit);
const step = (by: number) => { seconds.value = restSeconds(seconds.value + by, seconds.value); };
</script>

<template>
  <div class="set-row" role="group" :aria-label="label">
    <span class="set-label flex-1">{{ label }}</span>
    <button type="button" class="set-step" :disabled="seconds <= REST_MIN" :aria-label="t('settings.rest.less', { what: props.label, n: REST_STEP })" @click="step(-REST_STEP)">−{{ REST_STEP }}</button>
    <label class="set-rest">
      <input v-model="text" type="text" inputmode="numeric" maxlength="3" autocomplete="off" :aria-label="label" @change="commit" @blur="commit" @focus="($event.target as HTMLInputElement).select()">
      <span>{{ t('settings.rest.seconds') }}</span>
    </label>
    <button type="button" class="set-step" :disabled="seconds >= REST_MAX" :aria-label="t('settings.rest.more', { what: props.label, n: REST_STEP })" @click="step(REST_STEP)">+{{ REST_STEP }}</button>
  </div>
</template>
