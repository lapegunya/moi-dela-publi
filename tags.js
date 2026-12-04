const hues = [263, 165, 34, 324, 208, 87, 12, 287, 132, 56, 231, 345];

export const tagKey = name => name.trim().normalize('NFC').toLocaleLowerCase('ru');

export function validTags(tags) {
  if (!Array.isArray(tags)) return [];
  return tags.filter(tag => tag && typeof tag.name === 'string' && tag.name.trim()
    && Number.isInteger(tag.hue) && tag.hue >= 0 && tag.hue < 360);
}

export function collectTags(catalog, tasks) {
  const tags = new Map();
  for (const source of [catalog, ...tasks.map(task => task.tags)]) {
    for (const tag of validTags(source)) {
      const key = tagKey(tag.name);
      if (!tags.has(key)) tags.set(key, tag);
    }
  }
  return tags;
}

export function includeTag(tags, name, preferredHue) {
  const key = tagKey(name);
  const existing = tags.get(key);
  if (existing) return existing;

  const used = new Set(Array.from(tags.values(), tag => tag.hue));
  let hue = Number.isInteger(preferredHue) && preferredHue >= 0 && preferredHue < 360 && !used.has(preferredHue)
    ? preferredHue : undefined;
  if (hue === undefined) hue = hues.find(value => !used.has(value));
  if (hue === undefined) {
    hue = (tags.size * 137 + 263) % 360;
    for (let count = 0; count < 360 && used.has(hue); count += 1) hue = (hue + 1) % 360;
  }
  const tag = { name, hue };
  tags.set(key, tag);
  return tag;
}

export function completedSince(days, now = new Date()) {
  if (!(days >= 1)) return null;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - days + 1);
  return start.getTime();
}

export function tagTintHex(hue) {
  const lightness = 0.93;
  const saturation = 0.7;
  const amplitude = saturation * Math.min(lightness, 1 - lightness);
  const channel = offset => {
    const position = (offset + hue / 30) % 12;
    const value = lightness - amplitude * Math.max(-1, Math.min(position - 3, 9 - position, 1));
    return Math.round(value * 255).toString(16).padStart(2, '0');
  };
  return [0, 8, 4].map(channel).join('').toUpperCase();
}
