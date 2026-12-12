// Сгенерировано tools/models/atlas.py — не править руками.
// Модели карты (ночь на 12-е, 2026-12-12): строка row*2 — 8 направлений, row*2+1 — маска цвета страны.
export const MODEL_FRAME = 96;
export const MODEL_ATLAS = {
  "soldier_ancient": {
    "row": 0,
    "scale": 3.26,
    "anchorY": 0.7245
  },
  "soldier_musket": {
    "row": 1,
    "scale": 3.582,
    "anchorY": 0.7577
  },
  "soldier_modern": {
    "row": 2,
    "scale": 3.728,
    "anchorY": 0.7573
  },
  "cavalry": {
    "row": 3,
    "scale": 3.85,
    "anchorY": 0.8527
  },
  "tank": {
    "row": 4,
    "scale": 4.628,
    "anchorY": 0.6523
  },
  "catapult": {
    "row": 5,
    "scale": 3.309,
    "anchorY": 0.6885
  },
  "cannon": {
    "row": 6,
    "scale": 3.775,
    "anchorY": 0.6632
  },
  "galley": {
    "row": 7,
    "scale": 5.408,
    "anchorY": 0.5255
  },
  "sailship": {
    "row": 8,
    "scale": 5.991,
    "anchorY": 0.6031
  },
  "warship": {
    "row": 9,
    "scale": 5.044,
    "anchorY": 0.5535
  },
  "plane": {
    "row": 10,
    "scale": 4.056,
    "anchorY": 0.6851
  },
  "castle": {
    "row": 11,
    "scale": 4.858,
    "anchorY": 0.663
  }
} as const;
export type ModelId = keyof typeof MODEL_ATLAS;
