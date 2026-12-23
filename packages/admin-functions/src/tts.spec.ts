import { describe, expect, it } from 'vitest';

import type { ResolvedVoice } from './tts.js';
import {
  DEFAULT_GEMINI_MODEL,
  VERTEX_TTS_MODEL,
  decodeVertexAudioBase64,
  parsePcmMime,
  vertexTtsBody,
  vertexTtsUrl,
  wavHeader,
} from './tts.js';

/**
 * Fallback header builder for raw PCM (`audio/l16` / `audio/pcm`). Gemini 3.8 unary calls
 * request native MP3 (or return complete WAV by default), so this is only invoked if a raw
 * PCM response arrives.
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
    expect(parsePcmMime('audio/l16')).toEqual({ sampleRate: 24_000, channels: 1 });
  });
});

describe('Gemini 3.8 TTS model & URL', () => {
  it('targets gemini-3.8-flash-tts on the global Vertex AI endpoint', () => {
    expect(DEFAULT_GEMINI_MODEL).toBe('gemini-3.8-flash-tts');
    expect(VERTEX_TTS_MODEL).toBe('gemini-3.8-flash-tts');
    expect(vertexTtsUrl('narrated-night-sky')).toBe(
      'https://aiplatform.googleapis.com/v1/projects/narrated-night-sky' +
        '/locations/global/publishers/google/models/gemini-3.8-flash-tts:generateContent',
    );
  });
});

/**
 * The Gemini 3.8 Flash TTS REST body shape is pinned here:
 * - `parts[].text` is read verbatim — style direction MUST live in `parts[].speechMetadata.style`
 * - `speechConfig.voiceConfig.voice` accepts prebuilt, library, and `voice_...` custom voices
 * - `generationConfig.responseFormat` requests native `AUDIO_MP3`
 * - `systemInstruction`, `temperature`, `topP`, `topK`, and `candidateCount` are never sent
 */
describe('vertexTtsBody', () => {
  const voice: ResolvedVoice = {
    provider: 'gemini',
    voice: 'Charon',
    promptText: null,
    speed: null,
    language: 'en-US',
  };

  it('asks for MP3 audio in the named voice and language, from a user turn', () => {
    const body = vertexTtsBody('The night is clear.', voice) as any;
    expect(body.contents).toEqual([
      { role: 'user', parts: [{ text: 'The night is clear.' }] },
    ]);
    expect(body.generationConfig).toEqual({
      responseModalities: ['AUDIO'],
      speechConfig: {
        languageCode: 'en-US',
        voiceConfig: { voice: 'Charon' },
      },
      responseFormat: [{ audio: { mimeType: 'AUDIO_MP3' } }],
    });
  });

  it('never sends systemInstruction or sampling parameters rejected by 3.8', () => {
    const body = vertexTtsBody('x', { ...voice, promptText: 'Read it slowly.' }) as any;
    expect(body).not.toHaveProperty('systemInstruction');
    expect(body.generationConfig).not.toHaveProperty('temperature');
    expect(body.generationConfig).not.toHaveProperty('topP');
    expect(body.generationConfig).not.toHaveProperty('topK');
    expect(body.generationConfig).not.toHaveProperty('candidateCount');
  });

  it('places style direction in speechMetadata.style rather than a separate text part', () => {
    const body = vertexTtsBody('The night is clear.', {
      ...voice,
      promptText: '  Low, soft, and calm.  ',
    }) as any;
    expect(body.contents[0].parts).toEqual([
      {
        text: 'The night is clear.',
        speechMetadata: { style: 'Low, soft, and calm.' },
      },
    ]);
  });

  it('omits speechMetadata when there is no direction or only whitespace', () => {
    const empty = vertexTtsBody('Just this.', voice) as any;
    expect(empty.contents[0].parts).toEqual([{ text: 'Just this.' }]);
    const blanks = vertexTtsBody('Just this.', { ...voice, promptText: '   ' }) as any;
    expect(blanks.contents[0].parts).toEqual([{ text: 'Just this.' }]);
  });

  it('passes custom Voice Design IDs straight through voiceConfig.voice', () => {
    const body = vertexTtsBody('Starlight.', { ...voice, voice: 'voice_abc123' }) as any;
    expect(body.generationConfig.speechConfig.voiceConfig.voice).toBe('voice_abc123');
  });
});

describe('decodeVertexAudioBase64', () => {
  it('passes native MP3 and complete WAV through unchanged without prepending a WAV header', () => {
    const mp3 = Buffer.from('ID3\x03\x00test-mp3').toString('base64');
    expect(decodeVertexAudioBase64(mp3, 'audio/mpeg')).toBe(mp3);
    expect(decodeVertexAudioBase64(mp3, 'audio/mp3')).toBe(mp3);

    const wav = Buffer.concat([wavHeader(4, 24_000, 1), Buffer.from([1, 2, 3, 4])]).toString(
      'base64',
    );
    expect(decodeVertexAudioBase64(wav, 'audio/wav')).toBe(wav);
  });

  it('wraps raw headerless PCM (audio/l16) in a 44-byte RIFF/WAVE header', () => {
    const pcm = Buffer.from([0, 1, 2, 3]);
    const wrapped = Buffer.from(
      decodeVertexAudioBase64(pcm.toString('base64'), 'audio/l16; rate=24000; channels=1'),
      'base64',
    );
    expect(wrapped.length).toBe(44 + pcm.length);
    expect(wrapped.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wrapped.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wrapped.subarray(44)).toEqual(pcm);
  });
});
