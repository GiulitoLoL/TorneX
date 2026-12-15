import { describe, expect, it } from "vitest";

import {
  drawMiniSlots,
  hasPlayedDescendant,
  miniBracket,
} from "../services/private-mini-bracket.js";

describe("cuadro de Torne-xitos", () => {
  it("incluye una sola vez a cada participante y reparte pases para todos los cupos", () => {
    for (let count = 2; count <= 16; count++) {
      const slots = drawMiniSlots(count, (max) => Math.floor(max / 2));
      const ids = slots.flat().filter((id) => id !== null);
      const size = 2 ** Math.ceil(Math.log2(count));
      expect([...ids].sort((a, b) => a - b)).toEqual(
        Array.from({ length: count }, (_, i) => i),
      );
      expect(slots).toHaveLength(size / 2);
      expect(slots.every(([a, b]) => a !== null || b !== null)).toBe(true);
      expect(slots.filter((pair) => pair.includes(null))).toHaveLength(
        size - count,
      );
    }
    expect(() => drawMiniSlots(1)).toThrow(RangeError);
    expect(() => drawMiniSlots(17)).toThrow(RangeError);
  });

  it("avanza pases y ganadores hasta la final", () => {
    const slots = [
      [0, 1],
      [2, null],
      [3, 4],
      [5, null],
    ];
    expect(miniBracket(slots)[0][1]).toEqual({
      left: 2,
      right: null,
      winner: 2,
      bye: true,
    });
    const rounds = miniBracket(slots, {
      "0:0": 1,
      "0:2": 4,
      "1:0": 2,
      "1:1": 4,
      "2:0": 4,
    });
    expect(rounds[1][0]).toEqual({ left: 1, right: 2, winner: 2, bye: false });
    expect(rounds[2][0].winner).toBe(4);
    expect(hasPlayedDescendant({ "1:0": 2 }, 0, 0, 3)).toBe(true);
    expect(hasPlayedDescendant({ "1:0": 2 }, 0, 2, 3)).toBe(false);
  });

  it("ignora resultados que no pertenecen al cruce", () => {
    expect(miniBracket([[0, 1]], { "0:0": 9 })[0][0].winner).toBeNull();
  });
});
