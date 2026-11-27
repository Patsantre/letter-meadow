import { describe, expect, it } from 'vitest';
import { ALPHABETS } from '../../src/alphabets.js';
import { SFX_NAMES } from '../../src/audio-core.js';
import {
  EVENT_COOLDOWN_SEC,
  EVENT_SFX,
  eventCooldown,
  objectPlaceEvent,
  sfxForEvent,
  shouldPlayEvent,
  voiceCharForTap,
} from '../../src/audio-events.js';

describe('маппинг игровых событий на SFX (SOUND_CONCEPT §2.1)', () => {
  it('каждое действие концепции отвечает своим ассетом', () => {
    expect(sfxForEvent('tap')).toBe('tap');
    expect(sfxForEvent('place')).toBe('place');
    expect(sfxForEvent('place-stone')).toBe('stone');
    expect(sfxForEvent('pin')).toBe('pin');
    expect(sfxForEvent('unpin')).toBe('unpin');
    expect(sfxForEvent('undo')).toBe('undo');
    expect(sfxForEvent('word')).toBe('word');
    expect(sfxForEvent('disperse')).toBe('disperse');
    expect(sfxForEvent('copy')).toBe('copy');
    expect(sfxForEvent('delete')).toBe('delete');
    expect(sfxForEvent('sway')).toBe('sway');
    expect(sfxForEvent('slide')).toBe('slide');
  });

  it('маппинг покрывает весь пак SFX без пропусков и дублей', () => {
    const mapped = Object.values(EVENT_SFX);
    expect(new Set(mapped).size).toBe(mapped.length);
    expect([...mapped].sort()).toEqual([...SFX_NAMES].sort());
  });

  it('все имена маппинга — известные ассеты пака', () => {
    for (const name of Object.values(EVENT_SFX)) expect(SFX_NAMES).toContain(name);
  });

  it('неизвестное событие не даёт звука', () => {
    for (const event of ['rotate', 'motion', 'camera', '', undefined, null, 42]) {
      expect(sfxForEvent(event)).toBeNull();
    }
  });
});

describe('постановка предмета: камни плотнее, остальное мягко', () => {
  it('группа камней даёт sfx_stone', () => {
    expect(objectPlaceEvent('stones')).toBe('place-stone');
    expect(sfxForEvent(objectPlaceEvent('stones'))).toBe('stone');
  });

  it('прочие группы дают мягкую постановку', () => {
    for (const group of ['wildflowers', 'mushrooms', 'shrubs-herbs', 'forest-wood', 'forest-plants', 'beach-sand', 'snow-ice']) {
      expect(objectPlaceEvent(group)).toBe('place');
    }
  });

  it('отсутствие/неизвестная группа не ломает постановку', () => {
    for (const group of [undefined, null, '', 'nope']) expect(objectPlaceEvent(group)).toBe('place');
  });
});

describe('спокойные лимиты частоты', () => {
  it('скольжение — симуляционное событие с паузой между звуками', () => {
    expect(EVENT_COOLDOWN_SEC.slide).toBeGreaterThan(0);
    expect(eventCooldown('slide')).toBe(EVENT_COOLDOWN_SEC.slide);
  });

  it('ответы на действие ребёнка звучат сразу, без задержки', () => {
    for (const event of ['tap', 'place', 'place-stone', 'pin', 'unpin', 'undo', 'word', 'disperse', 'copy', 'delete', 'sway']) {
      expect(eventCooldown(event)).toBe(0);
      expect(shouldPlayEvent(event, 10, 9.99)).toBe(true);
    }
  });

  it('первое скольжение звучит, повторное внутри паузы — нет', () => {
    expect(shouldPlayEvent('slide', 5, undefined)).toBe(true);
    expect(shouldPlayEvent('slide', 5, 4.5)).toBe(false);
    expect(shouldPlayEvent('slide', 5, 5 - EVENT_COOLDOWN_SEC.slide + 0.01)).toBe(false);
  });

  it('после паузы скольжение звучит снова', () => {
    const cooldown = EVENT_COOLDOWN_SEC.slide;
    expect(shouldPlayEvent('slide', 5 + cooldown, 5)).toBe(true);
    expect(shouldPlayEvent('slide', 5 + cooldown + 1, 5)).toBe(true);
  });

  it('повреждённая отметка прошлого запуска не глушит звук', () => {
    for (const last of [NaN, Infinity, -Infinity, null, '5']) {
      expect(shouldPlayEvent('slide', 5, last)).toBe(true);
    }
  });

  it('неизвестное событие не ограничивается паузой', () => {
    expect(eventCooldown('nope')).toBe(0);
    expect(shouldPlayEvent('nope', 1, 0.9)).toBe(true);
  });
});

describe('голосовая подсказка по касанию (необязательная, только ru)', () => {
  it('русская буква даёт свой символ для ассета voice/ru', () => {
    for (const char of ALPHABETS.ru.letters) expect(voiceCharForTap(char, 'ru')).toBe(char);
    expect(ALPHABETS.ru.letters).toHaveLength(33);
    expect(voiceCharForTap('ё', 'ru')).toBe('ё');
  });

  it('другие алфавиты молчат: ассетов нет, игра от голоса не зависит', () => {
    for (const char of ALPHABETS.en.letters) expect(voiceCharForTap(char, 'en')).toBeNull();
    for (const char of ALPHABETS.el.letters) expect(voiceCharForTap(char, 'el')).toBeNull();
  });

  it('не-буква и пустое значение не дают голос', () => {
    for (const char of ['', 'аб', undefined, null, 42, {}]) expect(voiceCharForTap(char, 'ru')).toBeNull();
    expect(voiceCharForTap('а', undefined)).toBeNull();
  });
});
