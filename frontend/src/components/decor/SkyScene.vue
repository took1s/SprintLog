<script setup lang="ts">
// Lebender Himmel hinter «Главная»: Sonne/Mond nach Uhrzeit, Hügel, Tor, Flutlicht (abends) und langsam ziehender Nebel.
// Reine Deko: kennt keine Trainingsdaten, fängt keine Tipps ab und wird nachgeladen. Fehlt sie, bleibt der schlichte
// Verlauf aus app.css (.home-sky) und der Bildschirm funktioniert genauso.
// Alles liegt im Band UNTER dem Text - Mond, Sonne und Sterne stehen nie hinter der Schrift.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { skyState, type Orb, type Rgb, type SkyMode } from '@/lib/sky';
import { skyClock } from '@/lib/theme';

const props = defineProps<{ mode: SkyMode }>();
const sky = computed(() => skyState(props.mode, skyClock.value));
const css = (c: Rgb) => `rgb(${c.join(' ')})`;
const zone = computed(() => ({
  '--sky-1': css(sky.value.colors[0]), '--sky-2': css(sky.value.colors[1]), '--sky-3': css(sky.value.colors[2]),
  '--hill-far': css(sky.value.hills[0]), '--hill-near': css(sky.value.hills[1]), '--fog': sky.value.fogColor.join(' '),
}));
const place = (o: Orb) => ({ left: `${8 + 84 * o.x}%`, bottom: `calc(var(--sky-low) + (var(--sky-band) - var(--sky-low) - var(--sky-top-gap)) * ${o.y.toFixed(3)})` });

// Nebel nur bewegen, wenn die Seite wirklich zu sehen ist (spart Akku; bei "Bewegung reduzieren" steht er ganz, siehe CSS)
const visible = ref(true);
const onVisibility = () => { visible.value = document.visibilityState !== 'hidden'; };
onMounted(() => { onVisibility(); document.addEventListener('visibilitychange', onVisibility); });
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibility));

/** Feste Sterne: x %, y %, Radius, Deckkraft. */
const STARS: readonly (readonly [number, number, number, number])[] = [
  [33.1, 13.4, 0.79, 0.74], [9.0, 37.2, 0.56, 0.57], [7.6, 35.5, 0.45, 0.37], [43.6, 8.3, 0.46, 0.4], [42.8, 55.3, 0.46, 0.42], [23.4, 42.9, 1.17, 0.92],
  [57.4, 28.6, 1.21, 0.94], [6.5, 57.2, 0.52, 0.52], [15.8, 11.3, 0.53, 0.54], [80.3, 15.2, 0.72, 0.7], [63.3, 27.1, 0.69, 0.68], [8.0, 7.7, 0.48, 0.47],
  [67.3, 30.5, 0.53, 0.54], [58.2, 32.1, 0.52, 0.53], [78.3, 47.3, 0.5, 0.5], [57.1, 36.6, 1.06, 0.88], [72.0, 21.9, 1.22, 0.94], [13.3, 29.9, 0.91, 0.8],
  [16.6, 34.3, 0.45, 0.37], [66.1, 51.4, 0.71, 0.69], [86.0, 23.5, 0.84, 0.77], [59.1, 40.0, 0.62, 0.62], [82.6, 62.6, 0.63, 0.63], [65.8, 7.8, 0.84, 0.77],
  [64.1, 65.6, 0.99, 0.84], [29.3, 27.9, 0.81, 0.75], [4.2, 32.6, 0.47, 0.45], [13.2, 7.7, 0.92, 0.81], [14.4, 19.4, 0.57, 0.58], [85.7, 9.0, 0.61, 0.62],
  [54.7, 58.8, 0.99, 0.84], [84.9, 21.3, 0.59, 0.6], [36.4, 58.8, 1.18, 0.92], [16.5, 14.9, 0.49, 0.49], [24.4, 34.1, 0.73, 0.7], [27.2, 4.3, 0.59, 0.6],
  [37.4, 39.1, 1.18, 0.92], [68.3, 36.0, 0.76, 0.72], [66.9, 7.3, 1.1, 0.89], [76.9, 58.2, 0.96, 0.83], [39.7, 28.7, 0.46, 0.41], [62.9, 7.9, 0.45, 0.39],
  [22.0, 14.1, 0.54, 0.55], [7.0, 4.0, 0.47, 0.44], [11.7, 26.5, 0.45, 0.37], [85.9, 42.1, 0.47, 0.44],
];
/** Mondkrater, nur angedeutet: x, y, rx, ry, Deckkraft (Radius des Mondes = 30). */
const CRATERS: readonly (readonly [number, number, number, number, number])[] = [
  [-11, -9, 12, 9, 0.2], [9, -13, 7, 5, 0.14], [11, 7, 10, 8, 0.18], [-9, 11, 7, 5, 0.12], [3, 20, 8, 4, 0.12], [-20, 3, 4, 7, 0.12], [2, -1, 5, 3, 0.1],
];
const TREES = 'M0,90L0,48L0,48L4.3,36.1L9,48L10,47L13.8,27.1L18,47L18,46L22.9,30.0L28,46L31,45L34.6,33.0L38,45L41,44L45.8,28.8L50,44L53,43L56.9,26.8L61,43L61,43L64.9,23.6L69,43L69,43L72.8,25.6L76,43L76,42L79.9,29.7L83,42L84,42L89.0,27.5L94,42L97,42L101.5,24.4L106,42L109,42L113.7,24.4L118,42L118,42L121.7,22.8L125,42L125,43L129.3,27.7L133,43L136,43L140.9,24.8L146,43L149,44L152.8,28.9L157,44L158,45L162.0,29.2L166,45L166,45L170.6,25.5L175,45L175,46L180.1,26.9L185,46L185,47L189.1,29.7L193,47L193,48L196.9,30.3L201,48L202,49L205.3,36.3L209,49L212,50L216.6,39.6L221,50L224,51L227.9,31.0L231,51L234,52L239.2,33.4L244,52L244,52L248.6,36.0L253,52L256,53L260.3,35.4L264,53L265,53L270.3,38.4L275,53L276,54L279.9,44.7L284,54L284,54L288.6,33.6L294,54L295,54L298.3,37.7L302,54L302,54L306.0,33.2L310,54L311,54L315.8,33.2L321,54L324,53L328.5,39.7L333,53L336,53L340.7,35.8L345,53L345,52L350.0,35.5L355,52L356,51L360.5,36.9L365,51L365,50L369.2,30.1L373,50L374,49L378.7,34.2L383,49L383,49L388.0,30.2L393,49L390,90z';
const MASTS = [{ x: '10%', y: 34, flip: 1 }, { x: '90%', y: 14, flip: -1 }] as const;
</script>

<template>
  <div class="sky-scene" :class="{ 'is-paused': !visible }" :style="zone" :data-mode="mode" :data-light="sky.light" aria-hidden="true" data-test="sky-scene">
      <div class="sky-band">
          <svg class="sky-fill" :style="{ opacity: sky.stars }"><circle v-for="(s, i) in STARS" :key="i" :cx="`${s[0]}%`" :cy="`${s[1]}%`" :r="s[2]" :opacity="s[3]" class="sky-white" /></svg>

          <div v-if="sky.sun.visible" class="sky-orb is-sun" :style="{ ...place(sky.sun), '--warm': sky.sunWarm }" data-test="sky-sun"></div>
          <div v-if="sky.moon.visible" class="sky-orb" :class="mode === 'red' ? 'is-red' : 'is-moon'" :style="place(sky.moon)" data-test="sky-moon">
              <svg viewBox="-30 -30 60 60"><ellipse v-for="(c, i) in CRATERS" :key="i" :cx="c[0]" :cy="c[1]" :rx="c[2]" :ry="c[3]" :opacity="c[4]" class="sky-crater" /></svg>
          </div>

          <svg class="sky-land" viewBox="0 0 390 90" preserveAspectRatio="none"><path class="sky-hill-far" d="M0,34C50,14 92,8 142,20S238,-10 296,8S360,6 390,-4V90H0z" /></svg>
          <div class="sky-fog" :style="{ opacity: sky.fog }"><i class="sky-fog-a"></i><i class="sky-fog-b"></i></div>
          <svg class="sky-land" viewBox="0 0 390 90" preserveAspectRatio="none"><path class="sky-hill-near" :d="TREES" /></svg>

          <svg class="sky-land">
              <defs><linearGradient id="sky-beam" x2="0.6" y2="1"><stop class="sky-stop" stop-opacity="0.4" /><stop class="sky-stop" offset="1" stop-opacity="0" /></linearGradient>
              <radialGradient id="sky-glow"><stop class="sky-stop" stop-opacity="0.75" /><stop class="sky-stop" offset="1" stop-opacity="0" /></radialGradient></defs>
              <svg v-for="m in MASTS" :key="m.x" :x="m.x" :y="m.y" class="sky-mast"><g :transform="`scale(${m.flip} 1)`">
                  <path :opacity="sky.lamps" fill="url(#sky-beam)" d="M0,2L56,70H-3z" />
                  <path class="sky-steel" d="M-1.2,70L-0.7,4H0.7L1.2,70zM-9,-6h18v11h-18z" />
                  <g :opacity="0.25 + 0.75 * sky.lamps" class="sky-white"><circle v-for="n in 6" :key="n" :cx="((n - 1) % 3) * 5 - 5" :cy="n > 3 ? 2 : -3" r="1.6" /></g>
                  <circle :opacity="sky.lamps" cy="-0.5" r="22" fill="url(#sky-glow)" data-test="sky-lamp" />
              </g></svg>
              <svg x="50%" y="33" class="sky-goal"><path d="M-22,34V0H22V34" /><path class="is-net" d="M-22,0L-14,8H14L22,0M-14,8V34M14,8V34" /></svg>
          </svg>
          <svg class="sky-land" viewBox="0 0 390 90" preserveAspectRatio="none"><path class="sky-pitch" d="M-6,76C84,86 126,70 200,57S330,22 396,40V100H-6z" vector-effect="non-scaling-stroke" /></svg>
      </div>
  </div>
</template>
