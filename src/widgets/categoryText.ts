/**
 * Each category page's search title and meta description (#724), apart from ./categories.ts so first load doesn't carry
 * them (#785): a built page has them in its HTML, and the app loads them when a visitor moves to a category
 * (src/site/category-meta.ts).
 */
import type { CategoryId } from './categories'

export interface CategoryText {
  /** The search title before ` · Matrix` (seo-check wants 30 to 65 characters in all). */
  title: string
  /** The meta description: unique, no shouted words. */
  description: string
}

export const categoryText: Readonly<Record<CategoryId, CategoryText>> = {
  'ui-kit': {
    title: 'UI Kit: Controls, Tiny Screens and Charts in Dots',
    description: 'The Matrix UI kit: toggles, sliders and knobs, a tiny OLED system, loaders and toasts, and a kit of charts, each one drawn live in dots.',
  },
  'dashboards': {
    title: 'Dashboards: Command Centres and Status Screens in Dots',
    description: 'Dot-matrix dashboards from Matrix: a command centre mosaic, a personal assistant, metro and ride screens, audio panels and lock screens.',
  },
  'devices': {
    title: 'Devices: Synth, Car Dash, Watch Faces and More in Dots',
    description: 'Devices drawn in dots: a playable synth and its scope, a car dash, eight watch faces, a film camera viewfinder and a desk of office machines.',
  },
  'live-data': {
    title: 'Live: Weather, Space and Transit Data in Dots',
    description: 'Live data in dots: the weather, where the ISS is now, the past day of earthquakes, a split-flap departures board and an agent heartbeat.',
  },
  'play': {
    title: 'Play: Dot Games, Physics and Faces to Touch',
    description: 'Games and toys in dots: Hive and an arcade, physics you can poke, faces that look back, a camera mirror and a tree of timelines.',
  },
  'art': {
    title: 'Art: Film Frames, a Koi Pond, Light and Type in Dots',
    description: 'Dot art from Matrix: animated film scenes, a living koi pond, background shots, frost and paper, raster light, 3D scenes and moving type.',
  },
  'experiments': {
    title: 'Lab: Fractals, Algorithms and Engine Experiments',
    description: 'Engine experiments in dots: spaced squares, old demo effects, fractals, stippling and other algorithms, living fields, programs and a GPU field.',
  },
}
