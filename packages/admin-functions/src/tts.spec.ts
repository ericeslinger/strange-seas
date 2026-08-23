import { describe, expect, it } from 'vitest';

import type { ResolvedVoice } from './tts.js';
import { parsePcmMime, vertexTtsBody, wavHeader } from './tts.js';

/**
 * The Vertex speech path returns raw PCM, so the only thing between a correct render and a
 * silent one is 44 bytes of header. It is pure arithmetic and worth pinning: every failure
 * mode here presents as "the model returned nothing", which sends the reader after a quota
 * problem that does not exist.
 */
describe('wavHeader', () => {
  const header = wavHeader(917_760, 24_000, 1);

  it('is a 44-byte RIFF/WAVE header', () => {
    expect(header.length).toBe(44);
    expect(header.toString('ascii', 0, 4)).toBe('RIFF');
    expect(header.toString('ascii', 8, 12)).toBe('WAVE');
    expect(header.toString('ascii', 12, 16)).toBe('fmt ');
    expect(header.toString('ascii', 36, 40)).toBe('data');
  });

  it('declares uncompressed 16-bit PCM at the rate it was given', () => {
    expect(header.readUInt16LE(20)).toBe(1); // 1 = PCM
    expect(header.readUInt16LE(22)).toBe(1); // channels
    expect(header.readUInt32LE(24)).toBe(24_000); // sample rate
    expect(header.readUInt16LE(34)).toBe(16); // bits per sample
  });

  it('gets both lengths right, which is what a player actually reads', () => {
    // RIFF size counts everything after its own field: 36 + payload. The data size is the
    // payload alone. Swapping them truncates the clip by 44 bytes or overruns the buffer.
    expect(header.readUInt32LE(4)).toBe(917_760 + 36);
    expect(header.readUInt32LE(40)).toBe(917_760);
    expect(header.readUInt32LE(28)).toBe(24_000 * 2); // byte rate, mono 16-bit
    expect(header.readUInt16LE(32)).toBe(2); // block align
  });

  it('follows the rate rather than assuming it', () => {
    expect(wavHeader(100, 48_000, 2).readUInt32LE(24)).toBe(48_000);
    expect(wavHeader(100, 48_000, 2).readUInt32LE(28)).toBe(48_000 * 4);
  });
});

describe('parsePcmMime', () => {
  it('reads what the model actually sends', () => {
    expect(parsePcmMime('audio/l16; rate=24000; channels=1')).toEqual({
      sampleRate: 24_000,
      channels: 1,
    });
  });

  it('falls back to the observed defaults rather than to zero', () => {
    // A sample rate of 0 is an unplayable file; the observed format is the better guess when
    // the header stops saying. A rate that is wrong by a factor plays as a chipmunk, which at
    // least announces itself.
    expect(parsePcmMime('audio/l16')).toEqual({ sampleRate: 24_000, channels: 1 });
  });
});

/**
 * The body shape is the whole difficulty on this path: every wrong shape returns the same
 * bare `INVALID_ARGUMENT` that names no argument, so the shape is pinned here rather than
 * rediscovered by probing. N16 shipped the style direction in `systemInstruction`, which
 * these models reject outright; that regression is what these tests exist to catch.
 */
describe('vertexTtsBody', () => {
  const voice: ResolvedVoice = {
    provider: 'vertex',
    voice: 'Charon',
    promptText: null,
    speed: null,
    language: 'en-US',
  };

  it('asks for audio in the named voice, from a user turn', () => {
    const body = vertexTtsBody('The night is clear.', voice) as any;
    expect(body.contents[0].role).toBe('user'); // omitting it is a 400
    expect(body.contents[0].parts).toEqual([{ text: 'The night is clear.' }]);
    expect(body.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe(
      'Charon',
    );
  });

  it('never sends systemInstruction, which these models reject', () => {
    const body = vertexTtsBody('x', { ...voice, promptText: 'Read it slowly.' });
    expect(body).not.toHaveProperty('systemInstruction');
  });

  it('puts the direction in its own part ahead of the text', () => {
    // Not concatenated: glueing the sleep register onto the script tripped the safety
    // classifier where the same words split across two parts did not.
    const body = vertexTtsBody('The night is clear.', {
      ...voice,
      promptText: 'Read it slowly.',
    }) as any;
    expect(body.contents[0].parts).toEqual([
      { text: 'Read it slowly.' },
      { text: 'The night is clear.' },
    ]);
  });

  it('sends the text alone when there is no direction', () => {
    const body = vertexTtsBody('Just this.', voice) as any;
    expect(body.contents[0].parts).toHaveLength(1);
  });
});
