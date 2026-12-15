import { randomInt } from "node:crypto";

function shuffle(values, random = randomInt) {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function drawMiniSlots(count, random = randomInt) {
  if (!Number.isInteger(count) || count < 2 || count > 16)
    throw new RangeError("La cantidad debe estar entre 2 y 16");
  const size = 2 ** Math.ceil(Math.log2(count));
  const pairCount = count - size / 2;
  const ids = shuffle(
    Array.from({ length: count }, (_, index) => index),
    random,
  );
  const pairs = [];
  let cursor = 0;
  for (let i = 0; i < size / 2; i++) {
    pairs.push(
      i < pairCount ? [ids[cursor++], ids[cursor++]] : [ids[cursor++], null],
    );
  }
  return shuffle(pairs, random);
}

export function miniBracket(slots, results = {}) {
  const rounds = [];
  let pairs = slots;
  while (pairs.length) {
    const round = rounds.length;
    const matches = pairs.map(([left, right], match) => {
      const recorded = results[`${round}:${match}`];
      const bye = round === 0 && (left === null || right === null);
      const winner = bye
        ? (left ?? right)
        : left !== null &&
            right !== null &&
            (recorded === left || recorded === right)
          ? recorded
          : null;
      return { left, right, winner, bye };
    });
    rounds.push(matches);
    if (matches.length === 1) break;
    pairs = [];
    for (let i = 0; i < matches.length; i += 2)
      pairs.push([matches[i].winner, matches[i + 1].winner]);
  }
  return rounds;
}

export function hasPlayedDescendant(results, round, match, roundCount) {
  let index = match;
  for (let next = round + 1; next < roundCount; next++) {
    index = Math.floor(index / 2);
    if (Object.hasOwn(results, `${next}:${index}`)) return true;
  }
  return false;
}
